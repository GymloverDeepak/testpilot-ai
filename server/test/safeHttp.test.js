// Tests for the SSRF-protected HTTP client, using local test servers.
// The default policy (public addresses only) must refuse them; a test-only
// policy that allows exactly one local port is used to test redirect handling.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { safeRequest, SafeHttpError } from '../src/utils/safeHttp.js';

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

let seenAuthHeader = null;
const target = await startServer((req, res) => {
  seenAuthHeader = req.headers.authorization ?? null;
  res.end('target reached');
});
const origin = await startServer((req, res) => {
  const routes = {
    '/ok': () => res.end('hello'),
    '/to-metadata': () => res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' }).end(),
    '/to-private': () => res.writeHead(301, { Location: 'http://10.0.0.1/' }).end(),
    '/to-localhost-name': () => res.writeHead(302, { Location: `http://localhost:${target.port}/` }).end(),
    '/to-other-port': () => res.writeHead(307, { Location: `http://127.0.0.1:${target.port}/` }).end(),
    '/to-file': () => res.writeHead(302, { Location: 'file:///etc/passwd' }).end(),
    '/loop': () => res.writeHead(302, { Location: '/loop' }).end(),
    '/big': () => res.end(Buffer.alloc(2048, 'x')),
    '/big-chunked': () => {
      res.write(Buffer.alloc(1024, 'x'));
      res.end(Buffer.alloc(1024, 'x'));
    },
    '/slow': () => setTimeout(() => res.end('late'), 2000),
  };
  (routes[req.url] || (() => res.writeHead(404).end()))();
});

after(() => {
  origin.server.close();
  target.server.close();
});

const base = `http://127.0.0.1:${origin.port}`;
// Test-only policy: allow the origin server's port on loopback, nothing else non-public.
const allowOriginOnly = (ip, port) => ip === '127.0.0.1' && port === origin.port;
const opts = (extra = {}) => ({ allowHttp: true, addressPolicy: allowOriginOnly, ...extra });

const isBlocked = (err) => err instanceof SafeHttpError && err.code === 'BLOCKED_DESTINATION';

test('default policy refuses loopback IP literals', async () => {
  await assert.rejects(safeRequest(`${base}/ok`, { allowHttp: true }), isBlocked);
});

test('default policy refuses hostnames that resolve to loopback (localhost)', async () => {
  await assert.rejects(safeRequest(`http://localhost:${origin.port}/ok`, { allowHttp: true }), isBlocked);
});

test('default policy refuses private and metadata IPs without connecting', async () => {
  for (const url of ['http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://2130706433/']) {
    await assert.rejects(safeRequest(url, { allowHttp: true, timeoutMs: 2000 }), isBlocked, url);
  }
});

test('http is refused unless explicitly allowed; other schemes always', async () => {
  await assert.rejects(safeRequest('http://example.com/'), isBlocked);
  await assert.rejects(safeRequest('file:///etc/passwd', { allowHttp: true }), isBlocked);
});

test('allowed origin works when the policy allows it', async () => {
  const res = await safeRequest(`${base}/ok`, opts());
  assert.equal(res.status, 200);
  assert.equal(res.body.toString(), 'hello');
});

test('redirects to metadata, private IPs, localhost names or other ports are revalidated and blocked', async () => {
  for (const path of ['/to-metadata', '/to-private', '/to-localhost-name', '/to-other-port', '/to-file']) {
    await assert.rejects(safeRequest(`${base}${path}`, opts()), isBlocked, path);
  }
});

test('host allowlist is enforced on redirects', async () => {
  const allowedHosts = [`127.0.0.1:${origin.port}`];
  const policy = (ip, port) => ip === '127.0.0.1' && (port === origin.port || port === target.port);
  await assert.rejects(
    safeRequest(`${base}/to-other-port`, { allowHttp: true, addressPolicy: policy, allowedHosts }),
    isBlocked
  );
});

test('Authorization header is dropped when a redirect changes host', async () => {
  const policy = (ip, port) => ip === '127.0.0.1' && (port === origin.port || port === target.port);
  seenAuthHeader = 'unset';
  const res = await safeRequest(`${base}/to-other-port`, {
    allowHttp: true,
    addressPolicy: policy,
    headers: { Authorization: 'Bearer secret' },
  });
  assert.equal(res.body.toString(), 'target reached');
  assert.equal(seenAuthHeader, null);
});

test('redirect loops stop after the limit', async () => {
  await assert.rejects(safeRequest(`${base}/loop`, opts()), (err) => err.code === 'TOO_MANY_REDIRECTS');
});

test('response size limit is enforced (declared and streamed)', async () => {
  await assert.rejects(safeRequest(`${base}/big`, opts({ maxBytes: 1000 })), (err) => err.code === 'TOO_LARGE');
  await assert.rejects(safeRequest(`${base}/big-chunked`, opts({ maxBytes: 1500 })), (err) => err.code === 'TOO_LARGE');
});

test('timeout is enforced', async () => {
  const started = Date.now();
  await assert.rejects(safeRequest(`${base}/slow`, opts({ timeoutMs: 300 })), (err) => err.code === 'TIMEOUT');
  assert.ok(Date.now() - started < 1500);
});
