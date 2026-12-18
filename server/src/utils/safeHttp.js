// Outbound HTTP client with SSRF protection. Use it for every request the
// server makes to an external host.
//
// - Only http(s); optional host allowlist, re-applied on every redirect.
// - Every resolved IP is checked inside the socket's DNS lookup, so the
//   connection goes to exactly the address that was validated (no DNS-rebinding
//   window between check and connect). IP-literal hosts are checked directly.
// - Redirects are followed manually (max 3) and each target is fully revalidated.
//   The Authorization header is dropped when a redirect changes host.
// - Overall deadline and a maximum response size.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { bareHostname, isPublicAddress } from './networkSafety.js';

export class SafeHttpError extends Error {
  /** code: BLOCKED_DESTINATION | INVALID_URL | TIMEOUT | TOO_LARGE | TOO_MANY_REDIRECTS | NETWORK */
  constructor(code, message) {
    super(message);
    this.name = 'SafeHttpError';
    this.code = code;
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** DNS lookup for http(s).request that refuses non-public addresses. */
function createGuardedLookup(isAllowed, port) {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
      if (err) return callback(err);
      if (!addresses.length || addresses.some((a) => !isAllowed(a.address, port))) {
        return callback(new SafeHttpError('BLOCKED_DESTINATION', 'Destination resolves to a blocked address'));
      }
      if (options.all) return callback(null, addresses);
      return callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

function assertUrlAllowed(url, { allowedHosts, allowHttp, isAllowed }) {
  const protocolOk = url.protocol === 'https:' || (allowHttp && url.protocol === 'http:');
  if (!protocolOk) throw new SafeHttpError('BLOCKED_DESTINATION', `Protocol ${url.protocol} is not allowed`);
  if (url.username || url.password) throw new SafeHttpError('BLOCKED_DESTINATION', 'Credentials in URLs are not allowed');
  if (allowedHosts && !allowedHosts.includes(url.host.toLowerCase())) {
    throw new SafeHttpError('BLOCKED_DESTINATION', 'Host is not allowed');
  }
  const host = bareHostname(url);
  const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
  if (net.isIP(host) && !isAllowed(host, port)) {
    throw new SafeHttpError('BLOCKED_DESTINATION', 'Destination address is blocked');
  }
}

function requestOnce(url, { method, headers, maxBytes, deadline, isAllowed }) {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new SafeHttpError('TIMEOUT', 'Request timed out'));

    const lib = url.protocol === 'https:' ? https : http;
    const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
    const req = lib.request(url, {
      method,
      headers,
      agent: false, // fresh connection; never reuse a pooled socket
      lookup: createGuardedLookup(isAllowed, port),
    });

    // Settle exactly once, then tear the connection down.
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        req.destroy();
        reject(error);
      } else {
        resolve(value);
      }
    };
    const timer = setTimeout(() => finish(new SafeHttpError('TIMEOUT', 'Request timed out')), remaining);

    req.on('response', (res) => {
      if (Number(res.headers['content-length']) > maxBytes) {
        finish(new SafeHttpError('TOO_LARGE', 'Response is too large'));
        return;
      }
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) finish(new SafeHttpError('TOO_LARGE', 'Response is too large'));
        else chunks.push(chunk);
      });
      res.on('end', () => finish(null, { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', () => finish(new SafeHttpError('NETWORK', 'Connection lost while reading the response')));
    });

    req.on('error', (err) => {
      if (err instanceof SafeHttpError) return finish(err);
      if (err.cause instanceof SafeHttpError) return finish(err.cause);
      finish(new SafeHttpError('NETWORK', 'Network error while contacting the remote server'));
    });

    req.end();
  });
}

/**
 * Makes a GET (or other bodiless) request with SSRF protections.
 * @returns {Promise<{status:number, headers:object, body:Buffer, url:string}>}
 *
 * options.addressPolicy(ip, port) -> boolean lets tests allow one specific
 * local test server; production code must use the default (public addresses only).
 */
export async function safeRequest(rawUrl, options = {}) {
  const {
    method = 'GET',
    headers = {},
    timeoutMs = 10000,
    maxBytes = 5 * 1024 * 1024,
    maxRedirects = 3,
    allowedHosts = null, // e.g. ['api.github.com']
    allowHttp = false,
    addressPolicy = (ip) => isPublicAddress(ip),
  } = options;

  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SafeHttpError('INVALID_URL', 'Invalid URL');
  }

  const originalHost = url.host;
  const deadline = Date.now() + timeoutMs;
  let currentHeaders = { ...headers };

  for (let redirects = 0; ; redirects++) {
    assertUrlAllowed(url, { allowedHosts, allowHttp, isAllowed: addressPolicy });
    const response = await requestOnce(url, { method, headers: currentHeaders, maxBytes, deadline, isAllowed: addressPolicy });

    if (!REDIRECT_STATUSES.has(response.status) || !response.headers.location) {
      return { ...response, url: url.href };
    }
    if (redirects >= maxRedirects) throw new SafeHttpError('TOO_MANY_REDIRECTS', 'Too many redirects');

    try {
      url = new URL(response.headers.location, url);
    } catch {
      throw new SafeHttpError('INVALID_URL', 'Invalid redirect location');
    }
    // Never forward credentials to a different host.
    if (url.host !== originalHost) {
      currentHeaders = Object.fromEntries(
        Object.entries(currentHeaders).filter(([name]) => !['authorization', 'cookie'].includes(name.toLowerCase()))
      );
    }
  }
}
