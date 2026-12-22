// "Without Authentication" vs "With Authentication" modes. Runs real Chromium against a
// local fixture site with a cookie-based login (never the internet), through the real
// generic website adapter limited to the fixture's origin.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { useTempDataDir, startApp, api } from './helpers.js';

const dataDir = useTempDataDir('auth');
const { default: app } = await import('../src/app.js');
const { default: env } = await import('../src/config/env.js');
const { initDatabase, closeDatabase, getDb, now } = await import('../src/db/database.js');
const { insertProject } = await import('../src/db/projectRepository.js');
const { registerAdapterForTests } = await import('../src/execution/adapters/index.js');
const { default: website } = await import('../src/execution/adapters/website.js');
const { waitForActiveRun } = await import('../src/services/testRun.service.js');
const { loadRunAuthentication } = await import('../src/services/projectAuth.service.js');
const { decryptSecret } = await import('../src/utils/credentialCrypto.js');
const { makeRedactor } = await import('../src/execution/testContext.js');

env.execution.actionTimeoutMs = 2000;
env.execution.navigationTimeoutMs = 8000;
env.execution.testTimeoutMs = 25000;
env.execution.headless = true;

const USER = 'alice.tester@example.com';
const PASSWORD = 'S3cret-Passw0rd!';
const USER_B = 'bob.second@example.com';
const PASSWORD_B = 'An0ther-Secret#';

// ----- fixture site with a real login -----
const accounts = new Map([
  [USER, PASSWORD],
  [USER_B, PASSWORD_B],
]);
const sessions = new Map(); // token -> { user, uses }
// loginMode decides how a failed sign-in looks: 'alert' (role=alert message), 'pb' (ParaBank-style
// <p class="error"> without a role), 'silent' (form shown again, no message), 'crash' (HTTP 500 for every POST).
const stats = { logins: [], failedLogins: 0, maxUses: Infinity, loginMode: 'alert', protectedHits: 0 };

const page = (title, body) => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const LOGIN = (error = '', captcha = false) =>
  page(
    'Sign in',
    `<h1>Sign in</h1><form method="post" action="/login">
<label>Email <input type="email" id="email" name="email"></label>
<label>Password <input type="password" id="pw" name="password"></label>
${captcha ? '<label>Solve the CAPTCHA: 3 + 4 = ?</label><input type="number" name="captcha">' : ''}
<button type="submit">Sign in</button>${error ? `<p role="alert">${error}</p>` : ''}</form>`
  );
const FORM_ONLY = `<form method="post" action="/login"><input type="text" name="email" class="input"><input type="password" name="password" class="input"><input type="submit" class="button" value="Log In"></form>`;
// Like ParaBank's index.htm: public page with the sign-in form in a side panel and a Register link.
const PORTAL = page('Portal', `<div id="leftPanel"><h2>Customer Login</h2>${FORM_ONLY}<p><a href="/register">Register</a></p></div><main><h1>Fixture Bank</h1><p>${'Public bank portal page. '.repeat(4)}</p></main>`);
// Like ParaBank's overview.htm when signed out: HTTP 500 error page that still contains the sign-in form.
const ERROR_PAGE = page('Error', `<div id="leftPanel">${FORM_ONLY}</div><h1 class="title">Error!</h1><p class="error">An internal error has occurred and has been logged.</p>`);
const PB_REJECTED = page('Error', `<div id="leftPanel">${FORM_ONLY}</div><h1 class="title">Error!</h1><p class="error">The username and password could not be verified.</p>`);
const REGISTER = page('Register', `<h1>Signing up is easy!</h1><p>${'Fill in the registration form to open an account. '.repeat(2)}</p><input type="text" name="firstName">`);
const HOME = page('Home', `<header><nav><a href="/">Home</a> <a href="/login">Log in</a></nav></header><main><h1>Fixture App</h1><p>${'Public landing page of the fixture application. '.repeat(3)}</p></main>`);

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(new URLSearchParams(data)));
  });
}

function sessionOf(req) {
  const token = /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];
  const s = token && sessions.get(token);
  if (!s) return null;
  s.uses += 1;
  if (s.uses > stats.maxUses) {
    sessions.delete(token); // expired
    return null;
  }
  return s;
}

function startSite() {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const send = (status, body, headers = {}) => {
        res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers });
        res.end(body);
      };
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/') return send(200, HOME);
      if (url.pathname === '/portal') return send(200, PORTAL);
      if (url.pathname === '/register') return send(200, REGISTER);
      if (url.pathname === '/broken-login') return send(500, ERROR_PAGE);
      if (url.pathname === '/submit-only') return send(400, 'Bad request', { 'content-type': 'text/plain' });
      if (url.pathname === '/down') return req.socket.destroy();
      if (url.pathname === '/login' && req.method === 'GET') return send(200, LOGIN());
      if (url.pathname === '/captcha-login') return send(200, LOGIN('', true));
      if (url.pathname === '/login' && req.method === 'POST') {
        const form = await readBody(req);
        const email = form.get('email');
        if (stats.loginMode === 'crash') return send(500, ERROR_PAGE);
        if (accounts.get(email) === form.get('password')) {
          const token = crypto.randomBytes(16).toString('hex');
          sessions.set(token, { user: email, uses: 0 });
          stats.logins.push(email);
          return send(302, '', { location: '/dashboard', 'set-cookie': `sid=${token}; Path=/; HttpOnly` });
        }
        stats.failedLogins += 1;
        if (stats.loginMode === 'pb') return send(200, PB_REJECTED);
        if (stats.loginMode === 'silent') return send(200, LOGIN());
        // Echoes the e-mail like many real sites do: it must still never reach logs or results.
        return send(200, LOGIN(`Invalid email or password for ${email}`));
      }
      if (url.pathname === '/dashboard' || url.pathname === '/account') {
        stats.protectedHits += 1;
        const s = sessionOf(req);
        if (!s) return send(302, '', { location: '/login' });
        return send(
          200,
          page('Dashboard', `<h1>Dashboard</h1><p>Welcome back, ${s.user}</p><p>${'Private content for signed-in users only. '.repeat(2)}</p><a href="/logout">Log out</a>`)
        );
      }
      return send(404, 'not found', { 'content-type': 'text/plain' });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

let baseUrl;
let close;
let site;
let origin;
let unregister;
let counter = 0;

function seedProject(applicationPath = '/') {
  counter += 1;
  return insertProject(
    {
      name: `Auth project ${counter}`,
      githubUrl: `https://github.com/auth-owner/repo-${counter}`,
      owner: 'auth-owner',
      repositoryName: `repo-${counter}`,
      applicationUrl: `${origin}${applicationPath}`,
      description: null,
      defaultBranch: 'main',
      repositoryVisibility: 'public',
      repositoryStatus: 'connected',
    },
    { status: 'completed', languages: {}, rootEntries: [], sourceFiles: [], totalFiles: 0, totalDirectories: 0 }
  );
}

function seedTestCase(projectId, title, { expected = 'It works.', testData = '', steps = ['Open the page.'], status = 'APPROVED', preconditions = '' } = {}) {
  const t = now();
  return Number(
    getDb()
      .prepare(
        `INSERT INTO test_cases (project_id, title, module, description, category, priority, preconditions, test_steps_json,
                                 test_data, expected_result, source_references_json, assumptions_json, confidence, review_status,
                                 created_at, updated_at)
         VALUES (?, ?, 'Authentication', 'Description.', 'FUNCTIONAL', 'HIGH', ?, ?, ?, ?, '[]', '[]', 0.9, ?, ?, ?)`
      )
      .run(projectId, title, preconditions, JSON.stringify(steps), testData, expected, status, t, t).lastInsertRowid
  );
}

const configure = (projectId, overrides = {}) =>
  api(baseUrl, 'PUT', `/projects/${projectId}/authentication`, {
    json: { enabled: true, loginUrl: `${origin}/login`, username: USER, password: PASSWORD, successCheck: '/dashboard', ...overrides },
  });

async function runAll(projectId) {
  const started = await api(baseUrl, 'POST', `/projects/${projectId}/test-runs`, { json: {} });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  await waitForActiveRun();
  const run = await api(baseUrl, 'GET', `/test-runs/${started.body.data.id}`);
  assert.equal(run.body.data.status, 'completed', JSON.stringify(run.body.data));
  const byTitle = {};
  for (const r of run.body.data.results) {
    const detail = await api(baseUrl, 'GET', `/test-results/${r.id}`);
    byTitle[detail.body.data.testCase.title] = detail.body.data;
  }
  return { run: run.body.data, byTitle, raw: JSON.stringify(run.body) + JSON.stringify(byTitle) };
}

/** Every file of the data directory (database, WAL, key file excluded) as one buffer. */
function dataFilesContain(text) {
  const needle = Buffer.from(text);
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (fs.readFileSync(file).includes(needle)) hits.push(path.relative(dataDir, file));
    }
  };
  walk(dataDir);
  return hits;
}

const resetStats = () => {
  stats.logins = [];
  stats.failedLogins = 0;
  stats.maxUses = Infinity;
  stats.loginMode = 'alert';
  stats.protectedHits = 0;
};
const SIGNED_IN = "User is signed in with the project's configured test account";

before(async () => {
  initDatabase();
  ({ baseUrl, close } = await startApp(app));
  site = await startSite();
  origin = `http://127.0.0.1:${site.address().port}`;
  unregister = registerAdapterForTests({ ...website, id: 'website-auth-fixture', publicWebTarget: false, matchesUrl: (url) => url.startsWith(origin) });
});

after(async () => {
  await waitForActiveRun();
  unregister?.();
  await new Promise((r) => site.close(r));
  await close();
  closeDatabase();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('authentication settings API', () => {
  test('missing or invalid settings are refused with clear field errors', async () => {
    const id = seedProject();
    const missing = await api(baseUrl, 'PUT', `/projects/${id}/authentication`, { json: { enabled: true } });
    assert.equal(missing.status, 400);
    const fields = missing.body.errors.map((e) => e.field);
    assert.deepEqual(fields.sort(), ['authentication.loginUrl', 'authentication.password', 'authentication.username']);
    assert.match(missing.body.errors.find((e) => e.field === 'authentication.password').message, /Password is required/);

    const otherSite = await configure(id, { loginUrl: 'https://evil.example.com/login' });
    assert.equal(otherSite.status, 400);
    assert.match(otherSite.body.message, /same site as the application URL/);

    const unknownKey = await configure(id, { token: 'x' });
    assert.equal(unknownKey.status, 400);
    const notJson = await fetch(`${baseUrl}/projects/${id}/authentication`, { method: 'PUT', body: 'enabled=true', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(notJson.status, 415);
    assert.equal((await configure(999999)).status, 404);
    assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM project_auth_settings').get().n, 0, 'nothing stored');
  });

  test('saved credentials are encrypted, never returned, kept per project and removable', async () => {
    const a = seedProject();
    const b = seedProject();
    const saved = await configure(a, { usernameSelector: '#email' });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const body = JSON.stringify(saved.body);
    assert.ok(!body.includes(PASSWORD) && !body.includes(USER), 'no credentials in the response');
    assert.equal(saved.body.data.username, 'al•••@ex•••');
    assert.equal(saved.body.data.passwordSaved, true);
    assert.equal(saved.body.data.usernameSelector, '#email');

    const project = await api(baseUrl, 'GET', `/projects/${a}`);
    assert.equal(project.body.data.authentication.enabled, true);
    assert.ok(!JSON.stringify(project.body).includes(PASSWORD));
    assert.equal((await api(baseUrl, 'GET', `/projects/${b}`)).body.data.authentication.enabled, false, 'other project unaffected');
    assert.ok(!JSON.stringify((await api(baseUrl, 'GET', '/projects')).body).includes(PASSWORD));

    // At rest: no plaintext anywhere in the data directory (database and WAL).
    getDb().pragma('wal_checkpoint(TRUNCATE)');
    assert.deepEqual(dataFilesContain(PASSWORD), []);
    assert.deepEqual(dataFilesContain(USER), []);
    const row = getDb().prepare('SELECT * FROM project_auth_settings WHERE project_id = ?').get(a);
    assert.match(row.password_encrypted, /^v1:/);
    assert.equal(decryptSecret(row.password_encrypted, { projectId: a, field: 'password' }), PASSWORD);
    // Bound to its project and field: copying the value to another project does not decrypt.
    assert.throws(() => decryptSecret(row.password_encrypted, { projectId: b, field: 'password' }), /cannot be decrypted/);
    assert.throws(() => decryptSecret(row.password_encrypted, { projectId: a, field: 'username' }), /cannot be decrypted/);

    // Update without username/password keeps the saved ones.
    const updated = await api(baseUrl, 'PUT', `/projects/${a}/authentication`, { json: { enabled: true, loginUrl: `${origin}/login`, successCheck: '#welcome' } });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    const loaded = loadRunAuthentication(a);
    assert.equal(loaded.password, PASSWORD);
    assert.equal(loaded.username, USER);
    assert.equal(loaded.successCheck, '#welcome');

    const removed = await api(baseUrl, 'DELETE', `/projects/${a}/authentication`);
    assert.equal(removed.status, 200);
    assert.equal(removed.body.data.enabled, false);
    assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM project_auth_settings WHERE project_id = ?').get(a).n, 0);

    // Deleting a project deletes its settings.
    await configure(b);
    await api(baseUrl, 'DELETE', `/projects/${b}`);
    assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM project_auth_settings WHERE project_id = ?').get(b).n, 0);
  });

  test('project creation checks authentication settings before contacting GitHub', async () => {
    const res = await api(baseUrl, 'POST', '/projects', {
      json: {
        name: 'Auth create',
        githubUrl: 'https://github.com/octocat/this-repository-does-not-exist-auth',
        applicationUrl: 'https://example.com',
        authentication: { enabled: true, loginUrl: 'https://example.com/login', username: 'someone' },
      },
    });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(res.body.errors[0].field, 'authentication.password');
  });

  test('redaction removes credentials and their URL-encoded forms', () => {
    const redact = makeRedactor([USER, PASSWORD]);
    assert.equal(redact(`user ${USER} pw ${PASSWORD} enc ${encodeURIComponent(USER)}`), 'user [hidden] pw [hidden] enc [hidden]');
    assert.equal(makeRedactor([])('unchanged'), 'unchanged');
  });
});

describe('Without Authentication (existing behaviour)', () => {
  test('no sign-in happens and the existing rules and statuses apply', async () => {
    resetStats();
    const id = seedProject();
    seedTestCase(id, 'Home page loads and renders correctly');
    seedTestCase(id, 'Login with valid credentials');
    seedTestCase(id, 'Login with invalid password shows an error', { testData: 'Email: wrong@example.com; Password: nope' });
    const plan = await api(baseUrl, 'GET', `/projects/${id}/test-runs/plan`);
    assert.deepEqual(plan.body.data.authentication, { enabled: false });
    const valid = plan.body.data.items.find((i) => /valid credentials/.test(i.title));
    assert.equal(valid.action, 'block');
    assert.match(valid.reason, /TestPilot stores no passwords for tested sites/, 'existing reason unchanged');

    const { run, byTitle } = await runAll(id);
    assert.equal(run.settings.authentication, undefined, 'run settings unchanged');
    assert.equal(byTitle['Home page loads and renders correctly'].status, 'PASSED');
    assert.equal(byTitle['Login with valid credentials'].status, 'BLOCKED');
    assert.equal(byTitle['Login with invalid password shows an error'].status, 'PASSED');
    assert.deepEqual(stats.logins, [], 'never signed in');
    assert.ok(!byTitle['Home page loads and renders correctly'].logs.some((l) => /Authentication|Sign in:/.test(l.message)));
  });
});

describe('test dependency classification (offline)', () => {
  test('ParaBank-style test cases: protected ones need a session, public ones do not', async () => {
    const { needsSignedInSession } = await import('../src/execution/authLogin.js');
    const needs = (title, preconditions, testData = '') => needsSignedInSession({ title, preconditions, testData });
    for (const title of ['View Accounts Overview', 'Perform Funds Transfer Between Accounts', 'Submit Bill Payment', 'Request Loan', 'View Transaction History']) {
      assert.equal(needs(title, SIGNED_IN, 'Configured test account'), true, title);
    }
    assert.equal(needs('Navigation to Registration Page', 'User is on the login page', 'None'), false);
    assert.equal(needs('Access Protected Dashboard Without Login', 'User is not signed in', 'None'), false);
    assert.equal(needs('API Health or Status Check', 'Application backend is running and accessible', 'None'), false);
    assert.equal(needs('Home page loads', ''), false);
    assert.equal(needs('Edit profile', 'User is logged in'), true);
  });
});

describe('With Authentication in Chromium', () => {
  test('valid login: PASSED; one shared sign-in reused by protected tests; public tests run signed out', async () => {
    resetStats();
    const id = seedProject();
    assert.equal((await configure(id)).status, 200);
    seedTestCase(id, 'Login with valid credentials succeeds');
    seedTestCase(id, 'Dashboard is shown after login', { steps: ['Open /dashboard.'], expected: 'The message "Welcome back" is shown.', preconditions: SIGNED_IN });
    seedTestCase(id, 'Signed-in user can open the protected account page', { steps: ['Open /account.'], preconditions: SIGNED_IN });
    seedTestCase(id, 'Home page loads and renders correctly');
    seedTestCase(id, 'Login with invalid password shows an error', { testData: 'Email: wrong@example.com; Password: nope' });
    seedTestCase(id, 'Protected dashboard redirects unauthenticated users to sign in', { steps: ['Open /dashboard without signing in.'] });
    seedTestCase(id, 'Pending signed-in check', { status: 'PENDING' });

    const plan = await api(baseUrl, 'GET', `/projects/${id}/test-runs/plan`);
    assert.deepEqual(plan.body.data.authentication, { enabled: true, applied: true });
    assert.equal(plan.body.data.items.find((i) => /valid credentials/.test(i.title)).scenarioId, 'website-valid-sign-in');

    const { run, byTitle, raw } = await runAll(id);
    for (const [title, result] of Object.entries(byTitle)) {
      assert.equal(result.status, 'PASSED', `${title}: ${result.status} ${result.reason || result.errorDetails || ''} ${JSON.stringify(result.logs.slice(-4))}`);
    }
    assert.equal(run.results.length, 6, 'pending test case not executed');
    assert.deepEqual(run.settings.authentication, { enabled: true, loginUrl: `${origin}/login` });
    // One shared sign-in for the protected tests + one by the "valid credentials" test itself.
    assert.deepEqual(stats.logins, [USER, USER]);
    assert.ok(byTitle['Signed-in user can open the protected account page'].logs.some((l) => /reusing the signed-in session/.test(l.message)), 'session reused');
    assert.ok(byTitle['Home page loads and renders correctly'].logs.some((l) => /does not need a signed-in user, so it runs signed out/.test(l.message)));
    const invalid = byTitle['Login with invalid password shows an error'];
    assert.ok(invalid.checks.some((c) => c.label === 'An error message is shown' && c.status === 'passed' && /Invalid email or password/.test(c.actual)), 'error message verified');
    assert.ok(byTitle['Dashboard is shown after login'].checks.some((c) => /Welcome back/.test(c.label) && c.status === 'passed'));
    // The page shows the e-mail and the form held the password: neither appears in results or storage.
    assert.ok(!raw.includes(PASSWORD) && !raw.includes(USER), 'no credentials in results or logs');
    getDb().pragma('wal_checkpoint(TRUNCATE)');
    assert.deepEqual(dataFilesContain(PASSWORD), []);
    assert.deepEqual(dataFilesContain(USER), []);
  });

  test('only public tests: no sign-in at all, results unaffected by authentication', async () => {
    resetStats();
    const id = seedProject('/portal');
    assert.equal((await configure(id, { loginUrl: `${origin}/portal`, password: 'Wrong-Password-123' })).status, 200);
    seedTestCase(id, 'Navigation to Registration Page', { preconditions: 'User is on the login page', expected: 'The registration page "Signing up is easy!" is shown.' });
    seedTestCase(id, 'Home page loads and renders correctly', { preconditions: 'Application backend is running and accessible' });
    const { byTitle } = await runAll(id);
    assert.equal(byTitle['Home page loads and renders correctly'].status, 'PASSED');
    const registration = byTitle['Navigation to Registration Page'];
    assert.ok(!/Authentication|sign-in failed/i.test(`${registration.reason || ''}`), registration.reason);
    assert.equal(stats.logins.length + stats.failedLogins, 0, 'public tests never trigger a sign-in');
  });

  test('wrong password with a verified message: sign-in test FAILED, protected tests BLOCKED and not executed, public tests PASSED', async () => {
    resetStats();
    const id = seedProject();
    assert.equal((await configure(id, { password: 'Wrong-Password-123' })).status, 200);
    seedTestCase(id, 'Dashboard is shown after login', { steps: ['Open /dashboard.'], preconditions: SIGNED_IN });
    seedTestCase(id, 'View Accounts Overview', { preconditions: SIGNED_IN, testData: 'Configured test account' });
    seedTestCase(id, 'Home page loads and renders correctly');
    seedTestCase(id, 'Login with valid credentials succeeds');

    const { byTitle, raw } = await runAll(id);
    for (const title of ['Dashboard is shown after login', 'View Accounts Overview']) {
      const r = byTitle[title];
      assert.equal(r.status, 'BLOCKED', title);
      assert.match(r.reason, /^Not executed: this test case needs a signed-in user, and signing in failed: The website rejected the configured credentials with the message "Invalid email or password/);
      assert.deepEqual(r.checks, [], 'not executed');
    }
    assert.equal(stats.protectedHits, 0, 'no protected page was opened without a session');
    assert.equal(byTitle['Home page loads and renders correctly'].status, 'PASSED', 'public test unaffected');
    const login = byTitle['Login with valid credentials succeeds'];
    assert.equal(login.status, 'FAILED');
    assert.match(login.errorDetails, /rejected the configured credentials/);
    // The failed shared sign-in is not repeated for every test (no account lockout).
    assert.equal(stats.failedLogins, 2, 'one shared attempt + one by the sign-in test');
    assert.ok(!raw.includes('Wrong-Password-123') && !raw.includes(USER));
  });

  test('login HTTP 500 before submitting (Login URL is an error page, like ParaBank overview.htm): BLOCKED, never FAILED', async () => {
    resetStats();
    const id = seedProject(); // application URL "/" has no sign-in form, so there is nothing to fall back to
    assert.equal((await configure(id, { loginUrl: `${origin}/broken-login` })).status, 200);
    seedTestCase(id, 'Login with valid credentials succeeds');
    seedTestCase(id, 'Rejected login with invalid password', { testData: 'Username: Configured test account; Password: InvalidPassword123' });
    seedTestCase(id, 'View Accounts Overview', { preconditions: SIGNED_IN });
    const { byTitle } = await runAll(id);
    for (const r of Object.values(byTitle)) assert.equal(r.status, 'BLOCKED', `${r.testCase.title}: ${r.status} ${r.errorDetails || ''}`);
    assert.match(byTitle['Login with valid credentials succeeds'].reason, /returned HTTP 500 before any credentials were entered \(server error\)/);
    assert.match(byTitle['View Accounts Overview'].reason, /Not executed: .*HTTP 500 before any credentials were entered/);
    assert.match(byTitle['Rejected login with invalid password'].reason, /HTTP 500 before any credentials were entered/);
    assert.equal(stats.logins.length + stats.failedLogins, 0, 'no credentials were submitted');
  });

  test('Login URL is an error page but the application URL shows the form (ParaBank index.htm): the form there is used, with a warning', async () => {
    resetStats();
    const id = seedProject('/portal');
    assert.equal((await configure(id, { loginUrl: `${origin}/broken-login` })).status, 200);
    seedTestCase(id, 'Dashboard is shown after login', { steps: ['Open /dashboard.'], preconditions: SIGNED_IN });
    seedTestCase(id, 'Login with valid credentials succeeds');
    const { byTitle } = await runAll(id);
    assert.equal(byTitle['Dashboard is shown after login'].status, 'PASSED', JSON.stringify(byTitle['Dashboard is shown after login'].logs));
    assert.equal(byTitle['Login with valid credentials succeeds'].status, 'PASSED');
    assert.ok(byTitle['Dashboard is shown after login'].logs.some((l) => l.level === 'warn' && /returned HTTP 500 before any credentials were entered, so the sign-in form on the application URL/.test(l.message)));
    const saved = getDb().prepare('SELECT login_url FROM project_auth_settings WHERE project_id = ?').get(id);
    assert.equal(saved.login_url, `${origin}/broken-login`, 'saved settings unchanged');
  });

  test('Login URL is the form submission endpoint (GET 400, like ParaBank login.htm): configuration error unless the form is found elsewhere', async () => {
    resetStats();
    const id = seedProject();
    assert.equal((await configure(id, { loginUrl: `${origin}/submit-only` })).status, 200);
    seedTestCase(id, 'View Accounts Overview', { preconditions: SIGNED_IN });
    const { byTitle } = await runAll(id);
    assert.equal(byTitle['View Accounts Overview'].status, 'BLOCKED');
    assert.match(byTitle['View Accounts Overview'].reason, /returned HTTP 400 .*looks like the form's submission endpoint/);
  });

  test('HTTP 500 after submitting the credentials: BLOCKED (server problem), not a rejection', async () => {
    resetStats();
    stats.loginMode = 'crash';
    const id = seedProject('/portal');
    assert.equal((await configure(id, { loginUrl: `${origin}/portal` })).status, 200);
    seedTestCase(id, 'Login with valid credentials succeeds');
    seedTestCase(id, 'Rejected login with invalid password');
    seedTestCase(id, 'View Accounts Overview', { preconditions: SIGNED_IN });
    const { byTitle } = await runAll(id);
    for (const r of Object.values(byTitle)) assert.equal(r.status, 'BLOCKED', `${r.testCase.title}: ${r.status}`);
    assert.match(byTitle['Login with valid credentials succeeds'].reason, /server returned HTTP 500 after the credentials were submitted \(POST \/login\)/);
    assert.match(byTitle['View Accounts Overview'].reason, /HTTP 500 after the credentials were submitted/);
    assert.match(byTitle['Rejected login with invalid password'].reason, /HTTP 500 after submitting/);
  });

  test('login page unreachable: BLOCKED (environment)', async () => {
    resetStats();
    const id = seedProject();
    assert.equal((await configure(id, { loginUrl: `${origin}/down` })).status, 200);
    seedTestCase(id, 'Login with valid credentials succeeds');
    seedTestCase(id, 'View Accounts Overview', { preconditions: SIGNED_IN });
    const { byTitle } = await runAll(id);
    assert.equal(byTitle['Login with valid credentials succeeds'].status, 'BLOCKED');
    assert.match(byTitle['Login with valid credentials succeeds'].reason, /could not be opened .*the login page is unreachable/);
    assert.equal(byTitle['View Accounts Overview'].status, 'BLOCKED');
  });

  test('invalid password with a ParaBank-style message (<p class="error">, no role): rejection verified, PASSED', async () => {
    resetStats();
    stats.loginMode = 'pb';
    const id = seedProject('/portal');
    assert.equal((await configure(id, { loginUrl: `${origin}/portal` })).status, 200);
    seedTestCase(id, 'Rejected login with invalid password', { testData: 'Username: Configured test account; Password: InvalidPassword123', expected: 'Sign-in fails and an error message is displayed.' });
    const { byTitle } = await runAll(id);
    const r = byTitle['Rejected login with invalid password'];
    assert.equal(r.status, 'PASSED', JSON.stringify(r.checks));
    assert.ok(r.checks.some((c) => c.label === 'An error message is shown' && /could not be verified/.test(c.actual)));
    assert.ok(r.logs.some((l) => /does not exist is used/.test(l.message)), 'real account never used for the wrong-password test');
  });

  test('invalid password without any error message: BLOCKED (not verifiable), never FAILED', async () => {
    resetStats();
    stats.loginMode = 'silent';
    const id = seedProject();
    assert.equal((await configure(id)).status, 200);
    seedTestCase(id, 'Rejected login with invalid password');
    const { byTitle } = await runAll(id);
    const r = byTitle['Rejected login with invalid password'];
    assert.equal(r.status, 'BLOCKED', JSON.stringify(r.checks));
    assert.ok(r.checks.some((c) => /Access is denied/.test(c.label) && c.status === 'passed'));
    assert.ok(r.checks.some((c) => c.label === 'An error message is shown' && c.status === 'unverifiable'));
  });

  test('configured credentials submitted, no message and no success: protected tests BLOCKED (unconfirmed), not FAILED', async () => {
    resetStats();
    stats.loginMode = 'silent';
    const id = seedProject();
    assert.equal((await configure(id, { password: 'Wrong-Password-123' })).status, 200);
    seedTestCase(id, 'Login with valid credentials succeeds');
    seedTestCase(id, 'View Accounts Overview', { preconditions: SIGNED_IN });
    const { byTitle } = await runAll(id);
    assert.equal(byTitle['Login with valid credentials succeeds'].status, 'BLOCKED');
    assert.match(byTitle['Login with valid credentials succeeds'].reason, /no error message or success could be verified/);
    assert.equal(byTitle['View Accounts Overview'].status, 'BLOCKED');
  });

  test('configuration problems are BLOCKED with the reason; public tests are unaffected', async () => {
    resetStats();
    const id = seedProject();
    assert.equal((await configure(id, { usernameSelector: '#no-such-field' })).status, 200);
    seedTestCase(id, 'Dashboard is shown after login', { steps: ['Open /dashboard.'], preconditions: SIGNED_IN });
    seedTestCase(id, 'Home page loads and renders correctly');
    let { byTitle } = await runAll(id);
    assert.equal(byTitle['Dashboard is shown after login'].status, 'BLOCKED');
    assert.match(byTitle['Dashboard is shown after login'].reason, /signing in failed: The username field selector "#no-such-field" matched no visible element/);
    assert.equal(byTitle['Home page loads and renders correctly'].status, 'PASSED');

    // Stored credentials that cannot be decrypted (e.g. the key changed): clear configuration error.
    assert.equal((await configure(id)).status, 200);
    getDb().prepare("UPDATE project_auth_settings SET password_encrypted = 'v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' WHERE project_id = ?").run(id);
    const shown = await api(baseUrl, 'GET', `/projects/${id}/authentication`);
    assert.equal(shown.body.data.status, 'error');
    assert.match(shown.body.data.problem, /Enter the user ID and password again/);
    ({ byTitle } = await runAll(id));
    assert.equal(byTitle['Dashboard is shown after login'].status, 'BLOCKED');
    assert.match(byTitle['Dashboard is shown after login'].reason, /cannot be decrypted/);
    assert.deepEqual(stats.logins, []);
  });

  test('a CAPTCHA on the login page blocks signed-in tests (environment), without attempting to sign in', async () => {
    resetStats();
    const id = seedProject();
    assert.equal((await configure(id, { loginUrl: `${origin}/captcha-login` })).status, 200);
    seedTestCase(id, 'Dashboard is shown after login', { steps: ['Open /dashboard.'], preconditions: SIGNED_IN });
    const { byTitle } = await runAll(id);
    assert.equal(byTitle['Dashboard is shown after login'].status, 'BLOCKED');
    assert.match(byTitle['Dashboard is shown after login'].reason, /CAPTCHA/);
    assert.equal(stats.failedLogins + stats.logins.length, 0);
  });

  test('an expired session is renewed once and the test retried', async () => {
    resetStats();
    stats.maxUses = 3; // the session expires after three page loads (incl. the page after sign-in)
    const id = seedProject();
    assert.equal((await configure(id)).status, 200);
    seedTestCase(id, 'Dashboard is shown after login', { steps: ['Open /dashboard.'], preconditions: SIGNED_IN });
    seedTestCase(id, 'Signed-in user can open the protected account page', { steps: ['Open /account.'], preconditions: SIGNED_IN });
    seedTestCase(id, 'Signed-in user sees the dashboard again', { steps: ['Open /dashboard.'], preconditions: SIGNED_IN });
    const { byTitle } = await runAll(id);
    for (const result of Object.values(byTitle)) assert.equal(result.status, 'PASSED', JSON.stringify(result.logs.slice(-5)));
    assert.ok(Object.values(byTitle).some((r) => r.logs.some((l) => /session had expired/.test(l.message))));
    assert.equal(stats.logins.length, 2, 'signed in again only once');
  });

  test('each project signs in with its own credentials', async () => {
    resetStats();
    const a = seedProject();
    const b = seedProject();
    assert.equal((await configure(a)).status, 200);
    assert.equal((await configure(b, { username: USER_B, password: PASSWORD_B })).status, 200);
    seedTestCase(a, 'Dashboard is shown after login', { steps: ['Open /dashboard.'], preconditions: SIGNED_IN });
    seedTestCase(b, 'Dashboard is shown after login', { steps: ['Open /dashboard.'], preconditions: SIGNED_IN });
    await runAll(a);
    const second = await runAll(b);
    assert.deepEqual(stats.logins, [USER, USER_B], 'no session or credentials shared between projects');
    assert.ok(!second.raw.includes(USER_B) && !second.raw.includes(PASSWORD_B));
  });
});
