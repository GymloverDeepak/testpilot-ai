// SSRF protection helpers: decide whether an IP address or hostname is a safe,
// public destination, and validate user-supplied URLs.
//
// Blocked: loopback, private (RFC 1918), carrier-grade NAT, link-local (incl.
// the 169.254.169.254 cloud metadata address), multicast, reserved,
// documentation and benchmarking ranges, unique-local IPv6, and IPv6 forms that
// embed an IPv4 address (mapped, compatible, NAT64), which are checked by their
// embedded IPv4 address.
import net from 'node:net';
import dns from 'node:dns';
import ApiError from './ApiError.js';

const blockList = new net.BlockList();

const BLOCKED_IPV4 = [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata (169.254.169.254)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay anycast
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, incl. broadcast 255.255.255.255
];

const BLOCKED_IPV6 = [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['64:ff9b:1::', 48], // local-use IPv4/IPv6 translation
  ['100::', 64], // discard-only
  ['2001::', 23], // IETF protocol assignments (incl. Teredo 2001::/32)
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4 (can tunnel to any IPv4 address)
  ['3fff::', 20], // documentation
  ['5f00::', 16], // segment routing
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // deprecated site-local
  ['ff00::', 8], // multicast
];

for (const [address, prefix] of BLOCKED_IPV4) blockList.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of BLOCKED_IPV6) blockList.addSubnet(address, prefix, 'ipv6');

/** Expands an IPv6 address into 8 numeric hextets, or null if it cannot be parsed. */
function ipv6ToHextets(address) {
  let addr = address;
  // Trailing embedded IPv4 (e.g. ::ffff:127.0.0.1) -> two hextets.
  const v4Match = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match) {
    const octets = v4Match[1].split('.').map(Number);
    addr = `${addr.slice(0, -v4Match[1].length)}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }
  const [head, tail] = addr.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const missing = 8 - headParts.length - tailParts.length;
  if (addr.includes('::') ? missing < 1 : missing !== 0) return null;
  const parts = [...headParts, ...Array(addr.includes('::') ? missing : 0).fill('0'), ...tailParts];
  const hextets = parts.map((p) => parseInt(p, 16));
  return hextets.length === 8 && hextets.every((h) => Number.isInteger(h) && h >= 0 && h <= 0xffff) ? hextets : null;
}

const hextetsToIPv4 = (h6, h7) => `${h6 >> 8}.${h6 & 0xff}.${h7 >> 8}.${h7 & 0xff}`;

/** Returns the IPv4 address embedded in an IPv6 address (mapped, compatible or NAT64), else null. */
function embeddedIPv4(hextets) {
  const [a, b, c, d, e, f, g, h] = hextets;
  const firstFiveZero = a === 0 && b === 0 && c === 0 && d === 0 && e === 0;
  if (firstFiveZero && f === 0xffff) return hextetsToIPv4(g, h); // ::ffff:a.b.c.d (mapped)
  if (firstFiveZero && f === 0 && (g !== 0 || h > 1)) return hextetsToIPv4(g, h); // ::a.b.c.d (compatible)
  if (a === 0x64 && b === 0xff9b && c === 0 && d === 0 && e === 0 && f === 0) return hextetsToIPv4(g, h); // NAT64
  return null;
}

/**
 * True when `address` is a public unicast IP that outbound requests may reach.
 * Anything unparsable counts as blocked.
 */
export function isPublicAddress(address) {
  if (typeof address !== 'string') return false;
  const ip = address.replace(/^\[|\]$/g, '');
  if (ip.includes('%')) return false; // zone IDs only appear on link-local addresses

  const family = net.isIP(ip);
  if (family === 4) return !blockList.check(ip, 'ipv4');
  if (family === 6) {
    const hextets = ipv6ToHextets(ip.toLowerCase());
    if (!hextets) return false;
    const v4 = embeddedIPv4(hextets);
    if (v4) return !blockList.check(v4, 'ipv4');
    return !blockList.check(ip, 'ipv6');
  }
  return false;
}

// Hostnames that always point at internal infrastructure.
const INTERNAL_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.intranet', '.lan', '.home', '.corp', '.home.arpa', '.localdomain'];

/** True for hostnames that obviously refer to local or internal machines. */
export function isInternalHostname(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host === 'localhost.localdomain') return true;
  if (INTERNAL_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  // Single-label names (e.g. "intranet", "db") resolve via internal DNS search domains.
  return net.isIP(host) === 0 && !host.includes('.');
}

/** URL hostname without IPv6 brackets. */
export const bareHostname = (url) => url.hostname.replace(/^\[|\]$/g, '');

const DNS_TIMEOUT_MS = 5000;

/**
 * Resolves `hostname` and returns all its addresses, rejecting if any is not public.
 * Throws an Error with `code` 'DNS_FAILED' or 'BLOCKED_DESTINATION'.
 */
export async function resolvePublicAddresses(hostname, { timeoutMs = DNS_TIMEOUT_MS } = {}) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('DNS lookup timed out'), { code: 'DNS_FAILED' })), timeoutMs);
  });
  try {
    const addresses = await Promise.race([dns.promises.lookup(hostname, { all: true, verbatim: true }), timeout]);
    if (!addresses.length) throw Object.assign(new Error('Hostname has no addresses'), { code: 'DNS_FAILED' });
    const blocked = addresses.find((a) => !isPublicAddress(a.address));
    if (blocked) throw Object.assign(new Error('Hostname resolves to a non-public address'), { code: 'BLOCKED_DESTINATION' });
    return addresses;
  } catch (err) {
    if (err.code === 'BLOCKED_DESTINATION' || err.code === 'DNS_FAILED') throw err;
    throw Object.assign(new Error('Hostname could not be resolved'), { code: 'DNS_FAILED' });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Validates a user-supplied application URL and returns its normalized form.
 * Rules: http/https only, no embedded credentials, public hostname, and every
 * DNS result must be a public address. The URL is NOT fetched.
 * Throws ApiError(400) with a field error for `field`.
 */
export async function assertSafeApplicationUrl(raw, { field = 'applicationUrl', resolveDns = true } = {}) {
  const fail = (message) => {
    throw new ApiError(400, message, { errors: [{ field, message }], code: 'UNSAFE_URL' });
  };

  const { url, problem } = checkApplicationUrlSyntax(raw);
  if (problem) fail(problem);

  const host = bareHostname(url);
  if (resolveDns && !net.isIP(host)) {
    try {
      await resolvePublicAddresses(host);
    } catch (err) {
      if (err.code === 'BLOCKED_DESTINATION') fail('This hostname points to a local, private or reserved address.');
      fail('This hostname could not be resolved. Check the URL.');
    }
  }

  url.hash = '';
  return url.href;
}

/**
 * Synchronous checks for an application URL (no DNS). Returns
 * { url } with the parsed URL, or { problem } with a user-facing message.
 */
export function checkApplicationUrlSyntax(raw) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    return { problem: 'Enter a full URL starting with http:// or https://.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { problem: 'Only http:// and https:// URLs are allowed.' };
  if (url.username || url.password) return { problem: 'URLs with a username or password are not allowed.' };
  if (url.href.length > 2048) return { problem: 'URL must be 2048 characters or fewer.' };

  const host = bareHostname(url);
  if (!host) return { problem: 'URL must include a hostname.' };
  if (net.isIP(host)) {
    if (!isPublicAddress(host)) return { problem: 'Local, private and reserved IP addresses are not allowed.' };
  } else if (isInternalHostname(host)) {
    return { problem: 'Local and internal hostnames (such as localhost) are not allowed.' };
  }
  return { url };
}
