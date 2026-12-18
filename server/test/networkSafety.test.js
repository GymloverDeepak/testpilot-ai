// Unit tests for SSRF address/hostname checks and URL parsing (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { isPublicAddress, isInternalHostname, checkApplicationUrlSyntax, resolvePublicAddresses } from '../src/utils/networkSafety.js';
import { parseGitHubRepoUrl } from '../src/utils/githubUrl.js';

test('blocks loopback, private, link-local, metadata and reserved IPv4', () => {
  for (const ip of [
    '127.0.0.1', '127.255.255.254', '0.0.0.0', '10.0.0.1', '172.16.5.4', '172.31.255.255', '192.168.1.1',
    '169.254.169.254', '169.254.0.1', '100.64.0.1', '192.0.2.10', '198.18.0.1', '203.0.113.5', '224.0.0.1',
    '240.0.0.1', '255.255.255.255',
  ]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
});

test('blocks loopback, unique-local, link-local and IPv4-embedding IPv6 forms', () => {
  for (const ip of [
    '::1', '::', 'fe80::1', 'fe80::1%eth0', 'fc00::1', 'fd12:3456::1', 'ff02::1', '2001:db8::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '::ffff:10.0.0.1', '::127.0.0.1',
    '64:ff9b::7f00:1', '64:ff9b::a9fe:a9fe', '2002:7f00:1::1', '[::1]',
  ]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
});

test('allows public IPv4 and IPv6 addresses', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '140.82.112.3', '2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8']) {
    assert.equal(isPublicAddress(ip), true, ip);
  }
});

test('rejects garbage as non-public', () => {
  for (const value of ['', 'localhost', 'not-an-ip', '999.1.1.1', '1.2.3', ':::1', null, undefined]) {
    assert.equal(isPublicAddress(value), false, String(value));
  }
});

test('flags internal hostnames', () => {
  for (const host of ['localhost', 'LOCALHOST', 'api.localhost', 'printer.local', 'metadata.google.internal', 'db', 'intranet', 'router.lan', 'nas.home.arpa', 'localhost.']) {
    assert.equal(isInternalHostname(host), true, host);
  }
  for (const host of ['example.com', 'github.com', 'staging.my-app.io']) {
    assert.equal(isInternalHostname(host), false, host);
  }
});

test('application URL syntax: rejects unsafe schemes, credentials and internal targets', () => {
  const rejected = [
    'javascript:alert(1)', 'file:///etc/passwd', 'ftp://example.com', 'gopher://example.com', 'data:text/html,hi',
    'http://localhost:3000', 'http://127.0.0.1', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5:8080', 'http://192.168.0.1', 'http://user:pass@example.com', 'https://admin@example.com',
    // Obfuscated forms of 127.0.0.1, normalized by the WHATWG URL parser.
    'http://2130706433/', 'http://0x7f000001/', 'http://0177.0.0.1/', 'http://127.1/',
    'http://[::ffff:127.0.0.1]/', 'http://metadata.google.internal/', 'not a url', '',
  ];
  for (const url of rejected) {
    assert.ok(checkApplicationUrlSyntax(url).problem, `should reject ${url}`);
  }
  for (const url of ['https://example.com', 'http://example.com:8080/app?x=1', 'https://8.8.8.8/']) {
    assert.equal(checkApplicationUrlSyntax(url).problem, undefined, `should accept ${url}`);
  }
});

test('DNS resolution rejects hostnames that resolve to loopback', async () => {
  await assert.rejects(resolvePublicAddresses('localhost'), (err) => err.code === 'BLOCKED_DESTINATION');
});

test('GitHub URL parsing accepts only github.com owner/repo URLs', () => {
  assert.deepEqual(parseGitHubRepoUrl('https://github.com/octocat/Hello-World'), {
    owner: 'octocat',
    repo: 'Hello-World',
    url: 'https://github.com/octocat/Hello-World',
  });
  assert.equal(parseGitHubRepoUrl('https://github.com/octocat/Hello-World.git/').repo, 'Hello-World');
  assert.equal(parseGitHubRepoUrl('https://www.github.com/a/b').owner, 'a');

  for (const url of [
    'http://github.com/a/b', // not https
    'https://gitlab.com/a/b',
    'https://github.com.evil.example/a/b',
    'https://evil.example/github.com/a/b',
    'https://github.com@evil.example/a/b',
    'https://user:pw@github.com/a/b',
    'https://github.com:8443/a/b',
    'https://github.com/a',
    'https://github.com/a/b/tree/main',
    'https://github.com/-bad/b',
    'https://github.com/a/..',
    'https://github.com/a/b%2F..%2F..',
    'https://api.github.com/repos/a/b',
    'github.com/a/b',
  ]) {
    assert.equal(parseGitHubRepoUrl(url), null, url);
  }
});
