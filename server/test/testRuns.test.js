// Phase 5: Playwright test execution. Runs real Chromium against a small local
// fixture site (never against the internet) through a test-only adapter, plus
// offline checks of the SauceDemo planner rules.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';

import { useTempDataDir, startApp, api } from './helpers.js';

const dataDir = useTempDataDir('testruns');
const { default: app } = await import('../src/app.js');
const { default: env } = await import('../src/config/env.js');
const { initDatabase, closeDatabase, getDb, now, storesFilesOnDisk } = await import('../src/db/database.js');
const { insertProject } = await import('../src/db/projectRepository.js');
const { registerAdapterForTests } = await import('../src/execution/adapters/index.js');
const { setBrowserLauncherForTests } = await import('../src/execution/runner.js');
const { waitForActiveRun, resetChromiumCheckForTests } = await import('../src/services/testRun.service.js');
const { planTestCase } = await import('../src/execution/planner.js');
const { quotedPhrases, summarizeOutcome } = await import('../src/execution/testContext.js');
const { default: saucedemo } = await import('../src/execution/adapters/saucedemo.js');
const { default: website, sectionNames, navigationTarget } = await import('../src/execution/adapters/website.js');

// Short timeouts keep the timeout test fast.
env.execution.actionTimeoutMs = 1500;
env.execution.navigationTimeoutMs = 10000;
env.execution.testTimeoutMs = 20000;
env.execution.headless = true;

let baseUrl;
let close;
let fixture;
let fixtureOrigin;
let unregister;
let counter = 0;

// ----- local fixture site -----
const PAGE = `<!doctype html><html><head><title>Fixture</title></head><body>
<h1 id="title">Fixture Store</h1>
<p id="notice">Welcome to the fixture</p>
<img src="https://external.example.invalid/tracker.png" alt="">
</body></html>`;

function startFixture() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(PAGE);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ----- second fixture: an ordinary website for the generic checks -----
const SITE_HOME = `<!doctype html><html><head><title>Site</title><meta name="viewport" content="width=device-width"></head><body>
<header><nav><a href="#features">Features</a> <a href="#install">Install</a> <a href="/settings">Settings</a></nav></header>
<main><h1>Welcome to the site</h1><p>${'A small landing page used to test generic website checks. '.repeat(3)}</p>
<img src="/logo.png" alt="logo" width="10" height="10">
<section id="features"><h2>Features</h2><p>Many features.</p></section>
<div style="height:1200px"></div>
<section id="install"><h2>Install</h2><p>Install steps.</p></section></main></body></html>`;
const SITE_SETTINGS = '<!doctype html><html><head><title>Settings</title></head><body><h1>Settings</h1><p>Settings page of the site with enough text to count as content.</p></body></html>';
const SITE_BROKEN = `<!doctype html><html><head><title>Broken</title></head><body><h1>Broken home page</h1>
<p>${'This page has problems that generic checks must report. '.repeat(3)}</p>
<img src="/missing.png" alt="missing"><div style="width:3000px;height:20px"></div>
<script>throw new Error('boom from the page');</script></body></html>`;
const SITE_LOGIN = (captcha) => `<!doctype html><html><head><title>Login</title></head><body><h1>Login</h1>
<form onsubmit="event.preventDefault(); document.getElementById('err').textContent = 'Invalid email or password';">
<input type="email" placeholder="Enter Email" style="display:block;width:200px"><input type="password" placeholder="Enter Password" style="display:block;width:200px">
${captcha ? '<label>Solve CAPTCHA: 4 + 8 = ?</label><input type="number" placeholder="Enter CAPTCHA answer">' : ''}
<button type="submit">Login</button><p id="err" role="alert"></p></form></body></html>`;
const SITE_PRIVATE = '<!doctype html><html><head><title>App</title></head><body><script>location.replace("/login")</script></body></html>';
const SITE_NUMBER = `<!doctype html><html><head><title>Calc</title></head><body><h1>Calculator</h1><p>${'Enter your weight to calculate things. '.repeat(3)}</p>
<input type="number" min="0" aria-label="Weight"></body></html>`;
// 1x1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

function startSite() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const send = (status, type, body) => {
        res.writeHead(status, { 'content-type': type });
        res.end(body);
      };
      if (req.url === '/') return send(200, 'text/html; charset=utf-8', SITE_HOME);
      if (req.url === '/settings') return send(200, 'text/html; charset=utf-8', SITE_SETTINGS);
      if (req.url === '/broken') return send(200, 'text/html; charset=utf-8', SITE_BROKEN);
      if (req.url === '/login') return send(200, 'text/html; charset=utf-8', SITE_LOGIN(false));
      if (req.url === '/captcha-login') return send(200, 'text/html; charset=utf-8', SITE_LOGIN(true));
      if (req.url === '/app') return send(200, 'text/html; charset=utf-8', SITE_PRIVATE);
      if (req.url === '/calc') return send(200, 'text/html; charset=utf-8', SITE_NUMBER);
      if (req.url === '/logo.png') return send(200, 'image/png', PNG);
      return send(404, 'text/plain', 'not found');
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}
let site;
let siteOrigin;
let unregisterSite;

const fixtureAdapter = () => ({
  id: 'fixture',
  name: 'Fixture',
  browser: 'chromium',
  matchesUrl: (url) => url.startsWith(fixtureOrigin),
  origin: (url) => new URL(url).origin,
  features: [{ name: 'Fixture page', supported: true }],
  unsupported: [{ pattern: /\bsearch/, reason: 'there is no search.' }],
  scenarios: [
    {
      id: 'fixture-pass',
      title: 'Title is shown',
      verifies: 'The fixture heading is shown.',
      matches: (tc) => /passes/i.test(tc.title),
      async run(page, t) {
        t.step('Open the fixture');
        await page.goto(`${t.baseUrl}/`);
        t.check('The heading is shown', (await page.locator('#title').innerText()) === 'Fixture Store', 'Heading: Fixture Store.');
      },
    },
    {
      id: 'fixture-fail',
      title: 'Missing text',
      verifies: 'A text that does not exist.',
      matches: (tc) => /fails/i.test(tc.title),
      async run(page, t) {
        await page.goto(`${t.baseUrl}/`);
        t.check('A checkout button is shown', (await page.locator('#checkout').count()) > 0, 'No checkout button.');
      },
    },
    {
      id: 'fixture-hang',
      title: 'Waits for a missing element',
      verifies: 'Times out.',
      matches: (tc) => /hangs/i.test(tc.title),
      async run(page, t) {
        await page.goto(`${t.baseUrl}/`);
        await page.locator('#never').click();
      },
    },
    {
      id: 'fixture-partial',
      title: 'Partly verifiable',
      verifies: 'One check passes, one cannot be verified.',
      matches: (tc) => /partial/i.test(tc.title),
      async run(page, t) {
        await page.goto(`${t.baseUrl}/`);
        t.check('The heading is shown', true, 'Heading shown.');
        t.unverifiable('Something the fixture does not have', 'Not available on the fixture.');
      },
    },
    {
      id: 'fixture-isolation',
      title: 'Storage starts empty',
      verifies: 'Each test gets a fresh browser context.',
      matches: (tc) => /isolation/i.test(tc.title),
      async run(page, t) {
        await page.goto(`${t.baseUrl}/`);
        const before = await page.evaluate(() => localStorage.getItem('marker'));
        await page.evaluate(() => localStorage.setItem('marker', 'set by an earlier test'));
        t.check('No data is left over from another test', before === null, `localStorage marker: ${before}.`);
      },
    },
  ],
});

async function seedProject(applicationUrl) {
  counter++;
  return await insertProject(
    {
      name: `Run project ${counter}`,
      githubUrl: `https://github.com/run-owner/repo-${counter}`,
      owner: 'run-owner',
      repositoryName: `repo-${counter}`,
      applicationUrl,
      description: null,
      defaultBranch: 'main',
      repositoryVisibility: 'public',
      repositoryStatus: 'connected',
    },
    { status: 'completed', languages: {}, rootEntries: [], sourceFiles: [], totalFiles: 0, totalDirectories: 0 }
  );
}

async function seedTestCase(projectId, title, reviewStatus = 'APPROVED', { expected = 'It works.', module = 'Fixture', testData = '', steps = ['Open the page.'] } = {}) {
  const t = now();
  const info = await getDb()
    .prepare(
      `INSERT INTO test_cases (project_id, title, module, description, category, priority, preconditions, test_steps_json,
                               test_data, expected_result, source_references_json, assumptions_json, confidence, review_status,
                               created_at, updated_at)
       VALUES (?, ?, ?, 'Description.', 'FUNCTIONAL', 'HIGH', '', ?, ?, ?, '[]', '[]', 0.9, ?, ?, ?) RETURNING id`
    )
    .run(projectId, title, module, JSON.stringify(steps), testData, expected, reviewStatus, t, t);
  return Number(info.lastInsertRowid);
}

/** Reads a ZIP (stored or deflated entries) into { name: text } using its central directory. */
function readZip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = {};
  for (let i = 0; i < count; i += 1) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString();
    const start = offset + 30 + buf.readUInt16LE(offset + 26) + buf.readUInt16LE(offset + 28);
    const data = buf.subarray(start, start + size);
    const raw = method === 8 ? zlib.inflateRawSync(data) : data;
    assert.equal(zlib.crc32(raw), buf.readUInt32LE(p + 16), `CRC of ${name}`);
    out[name] = raw.toString('utf8');
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

async function waitForRun(runId) {
  for (let i = 0; i < 300; i++) {
    const res = await api(baseUrl, 'GET', `/test-runs/${runId}`);
    if (res.body.data.status !== 'running') return res.body.data;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Run did not finish in time');
}

before(async () => {
  await initDatabase();
  ({ baseUrl, close } = await startApp(app));
  fixture = await startFixture();
  fixtureOrigin = `http://127.0.0.1:${fixture.address().port}`;
  unregister = registerAdapterForTests(fixtureAdapter());
  site = await startSite();
  siteOrigin = `http://127.0.0.1:${site.address().port}`;
  // The real generic adapter, limited to the local site (production refuses local addresses).
  unregisterSite = registerAdapterForTests({ ...website, id: 'website-fixture', publicWebTarget: false, matchesUrl: (url) => url.startsWith(siteOrigin) });
});

after(async () => {
  await waitForActiveRun();
  unregister?.();
  unregisterSite?.();
  await new Promise((r) => fixture.close(r));
  await new Promise((r) => site.close(r));
  await close();
  await closeDatabase();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('execution plan and safety checks', () => {
  test('the plan contains approved test cases only, with run/blocked decisions', async () => {
    const projectId = await seedProject(`${fixtureOrigin}/`);
    await seedTestCase(projectId, 'Heading passes');
    await seedTestCase(projectId, 'Product search works');
    await seedTestCase(projectId, 'Something nobody automated');
    await seedTestCase(projectId, 'Pending heading passes', 'PENDING');
    await seedTestCase(projectId, 'Rejected heading passes', 'REJECTED');
    const res = await api(baseUrl, 'GET', `/projects/${projectId}/test-runs/plan`);
    assert.equal(res.status, 200);
    const plan = res.body.data;
    assert.deepEqual(plan.counts, { approved: 3, pending: 1, rejected: 1, executable: 1, blocked: 2 });
    assert.equal(plan.items.length, 3);
    assert.ok(plan.items.every((i) => !/Pending|Rejected/.test(i.title)), 'pending and rejected are not planned');
    assert.equal(plan.items.find((i) => i.title === 'Heading passes').scenarioId, 'fixture-pass');
    assert.match(plan.items.find((i) => /search/.test(i.title)).reason, /Not applicable to Fixture: there is no search/);
    assert.match(plan.items.find((i) => /nobody/.test(i.title)).reason, /No reviewed automation scenario/);
  });

  test('compatibility covers every review status and changes nothing', async () => {
    const projectId = await seedProject(`${fixtureOrigin}/`);
    const pending = await seedTestCase(projectId, 'Heading passes', 'PENDING');
    await seedTestCase(projectId, 'Search for products', 'PENDING');
    await seedTestCase(projectId, 'Rejected heading passes', 'REJECTED');
    const before = (await getDb().prepare('SELECT id, review_status FROM test_cases WHERE project_id = ? ORDER BY id').all(projectId));
    const res = await api(baseUrl, 'GET', `/projects/${projectId}/test-runs/compatibility`);
    assert.equal(res.status, 200);
    const data = res.body.data;
    assert.deepEqual(data.counts, { total: 3, executable: 2, blocked: 1 });
    assert.equal(data.items.find((i) => i.testCaseId === pending).action, 'run');
    assert.equal(data.items.find((i) => i.testCaseId === pending).reviewStatus, 'PENDING');
    assert.match(data.items.find((i) => /search/i.test(i.title)).reason, /Not applicable/);
    assert.deepEqual((await getDb().prepare('SELECT id, review_status FROM test_cases WHERE project_id = ? ORDER BY id').all(projectId)), before);
    assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM test_runs WHERE project_id = ?').get(projectId)).n, 0);
    assert.equal((await api(baseUrl, 'GET', '/projects/999999/test-runs/compatibility')).status, 404);
  });

  test('pending, rejected and foreign test cases cannot be run; nothing to run -> 400', async () => {
    const projectId = await seedProject(`${fixtureOrigin}/`);
    const other = await seedProject(`${fixtureOrigin}/`);
    const pending = await seedTestCase(projectId, 'Pending passes', 'PENDING');
    const rejected = await seedTestCase(projectId, 'Rejected passes', 'REJECTED');
    const foreign = await seedTestCase(other, 'Foreign passes');

    const none = await api(baseUrl, 'POST', `/projects/${projectId}/test-runs`, { json: {} });
    assert.equal(none.status, 400);
    assert.equal(none.body.code, 'NO_APPROVED_TEST_CASES');

    for (const id of [pending, rejected, foreign]) {
      const res = await api(baseUrl, 'POST', `/projects/${projectId}/test-runs`, { json: { testCaseIds: [id] } });
      assert.equal(res.status, 400, `test case ${id}`);
      assert.equal(res.body.code, 'TEST_CASES_NOT_RUNNABLE');
    }
    const pendingMsg = await api(baseUrl, 'POST', `/projects/${projectId}/test-runs`, { json: { testCaseIds: [pending] } });
    assert.match(pendingMsg.body.message, /pending; only approved test cases can run/);
    assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM test_runs WHERE project_id = ?').get(projectId)).n, 0, 'no run created');

    for (const json of [{ testCaseIds: [] }, { testCaseIds: ['1'] }, { extra: true }, { testCaseIds: 5 }]) {
      assert.equal((await api(baseUrl, 'POST', `/projects/${projectId}/test-runs`, { json })).status, 400, JSON.stringify(json));
    }
  });

  test('internal targets are refused; other public sites get generic checks; unknown project -> 404', async () => {
    const internal = await seedProject('http://localhost:9/');
    await seedTestCase(internal, 'Heading passes');
    const res = await api(baseUrl, 'POST', `/projects/${internal}/test-runs`, { json: {} });
    assert.equal(res.status, 422);
    assert.equal(res.body.code, 'TARGET_NOT_SUPPORTED');
    const internalPlan = await api(baseUrl, 'GET', `/projects/${internal}/test-runs/plan`);
    assert.equal(internalPlan.body.data.target.supported, false);
    assert.equal(internalPlan.body.data.items.length, 0);

    const publicSite = await seedProject('https://app.example.com/');
    const home = await seedTestCase(publicSite, 'Verify landing page loads correctly');
    const nav = await seedTestCase(publicSite, 'Verify navigation to Settings screen');
    const bmi = await seedTestCase(publicSite, 'Verify BMI calculation result');
    const plan = (await api(baseUrl, 'GET', `/projects/${publicSite}/test-runs/plan`)).body.data;
    assert.equal(plan.target.supported, true);
    assert.equal(plan.target.id, 'website');
    assert.equal(plan.target.generic, true);
    assert.match(plan.target.description, /generic, read-only browser checks/);
    const by = Object.fromEntries(plan.items.map((i) => [i.testCaseId, i]));
    assert.equal(by[home].scenarioId, 'website-health');
    assert.equal(by[nav].scenarioId, 'website-navigation');
    // No scenario checks a BMI calculation: the fallback looks for the feature and reports what it saw (never passes).
    assert.equal(by[bmi].action, 'run');
    assert.equal(by[bmi].scenarioId, 'website-feature-presence');
    const boundary = await seedTestCase(publicSite, 'Verify error boundary handles runtime errors gracefully', 'APPROVED', { module: 'ErrorBoundary' });
    const validLogin = await seedTestCase(publicSite, 'Verify successful login with valid credentials', 'APPROVED', { module: 'Login' });
    const plan2 = (await api(baseUrl, 'GET', `/projects/${publicSite}/test-runs/plan`)).body.data;
    const by2 = Object.fromEntries(plan2.items.map((i) => [i.testCaseId, i]));
    assert.equal(by2[boundary].action, 'block');
    assert.match(by2[boundary].reason, /changing the application code/);
    assert.equal(by2[validLogin].action, 'block');
    assert.match(by2[validLogin].reason, /stores no passwords/);

    // A host that does not resolve is refused before any browser starts.
    const gone = await seedProject('https://does-not-exist.invalid/');
    await seedTestCase(gone, 'Verify landing page loads correctly');
    const goneRes = await api(baseUrl, 'POST', `/projects/${gone}/test-runs`, { json: {} });
    assert.equal(goneRes.status, 422);
    assert.equal(goneRes.body.code, 'TARGET_NOT_REACHABLE');
    assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM test_runs WHERE project_id = ?').get(gone)).n, 0);

    assert.equal((await api(baseUrl, 'POST', '/projects/999999/test-runs', { json: {} })).status, 404);
  });
});

describe('running approved test cases in Chromium', () => {
  let projectId;
  let run;
  const ids = {};

  test('a run executes approved test cases only and records every result', async () => {
    projectId = await seedProject(`${fixtureOrigin}/`);
    ids.pass = await seedTestCase(projectId, 'Heading passes', 'APPROVED', { expected: "The heading 'Fixture Store' is shown." });
    ids.fail = await seedTestCase(projectId, 'Checkout fails');
    ids.hang = await seedTestCase(projectId, 'Button hangs');
    ids.partial = await seedTestCase(projectId, 'Partial check');
    ids.search = await seedTestCase(projectId, 'Search for products');
    ids.iso1 = await seedTestCase(projectId, 'First isolation check');
    ids.iso2 = await seedTestCase(projectId, 'Second isolation check');
    ids.quoted = await seedTestCase(projectId, 'Quoted text passes', 'APPROVED', { expected: "The message 'Order shipped' is shown." });
    ids.pending = await seedTestCase(projectId, 'Pending passes', 'PENDING');
    ids.rejected = await seedTestCase(projectId, 'Rejected passes', 'REJECTED');

    const start = await api(baseUrl, 'POST', `/projects/${projectId}/test-runs`, { json: {} });
    assert.equal(start.status, 202, JSON.stringify(start.body));
    assert.equal(start.body.data.status, 'running');
    assert.equal(start.body.data.total, 8, 'only the 8 approved test cases');

    const second = await api(baseUrl, 'POST', `/projects/${projectId}/test-runs`, { json: {} });
    assert.equal(second.status, 409, 'concurrent runs are refused');
    assert.equal(second.body.code, 'RUN_IN_PROGRESS');

    run = await waitForRun(start.body.data.id);
    assert.equal(run.status, 'completed');
    const byCase = Object.fromEntries(run.results.map((r) => [r.testCaseId, r]));
    assert.equal(byCase[ids.pending], undefined, 'pending test case not executed');
    assert.equal(byCase[ids.rejected], undefined, 'rejected test case not executed');

    assert.equal(byCase[ids.pass].status, 'PASSED');
    assert.ok(byCase[ids.pass].checks.some((c) => c.label === 'The text "Fixture Store" is shown' && c.status === 'passed'), 'quoted text checked');
    assert.equal(byCase[ids.pass].hasScreenshot, false, 'no screenshot for passed tests');

    assert.equal(byCase[ids.fail].status, 'FAILED');
    assert.match(byCase[ids.fail].errorDetails, /A checkout button is shown: No checkout button/);
    assert.equal(byCase[ids.fail].hasScreenshot, true);

    assert.equal(byCase[ids.hang].status, 'FAILED');
    assert.match(byCase[ids.hang].errorDetails, /Timeout 1500ms exceeded/);
    assert.equal(byCase[ids.hang].hasScreenshot, true);

    assert.equal(byCase[ids.partial].status, 'BLOCKED', 'unverifiable expectations never pass');
    assert.match(byCase[ids.partial].reason, /Partly verified/);

    assert.equal(byCase[ids.search].status, 'BLOCKED');
    assert.match(byCase[ids.search].reason, /Not applicable/);
    assert.equal(byCase[ids.search].actualResult, 'Not executed.');

    assert.equal(byCase[ids.iso1].status, 'PASSED');
    assert.equal(byCase[ids.iso2].status, 'PASSED', 'second test does not see storage of the first: isolated contexts');

    assert.equal(byCase[ids.quoted].status, 'FAILED', 'a quoted message that is not shown fails');
    assert.match(byCase[ids.quoted].errorDetails, /"Order shipped" is shown: Not shown/);

    assert.deepEqual(
      { total: run.total, passed: run.passed, failed: run.failed, blocked: run.blocked, skipped: run.skipped },
      { total: 8, passed: 3, failed: 3, blocked: 2, skipped: 0 }
    );
    for (const r of run.results.filter((x) => x.status !== 'BLOCKED' || x.scenarioId)) {
      assert.ok(r.startedAt && r.endedAt && r.durationMs >= 0, `timing recorded for TC-${r.testCaseId}`);
    }
  });

  test('results, logs and screenshots are stored in SQLite and served safely', async () => {
    const failed = run.results.find((r) => r.testCaseId === ids.fail);
    const detail = await api(baseUrl, 'GET', `/test-results/${failed.id}`);
    assert.equal(detail.status, 200);
    const d = detail.body.data;
    assert.equal(d.runId, run.id);
    assert.equal(d.testCaseId, ids.fail);
    assert.equal(d.expectedResult, 'It works.');
    assert.equal(d.screenshotPath, `screenshots/project-${projectId}/run-${run.id}/result-${failed.id}.png`);
    assert.equal(d.screenshotFile, undefined, 'internal file name field not exposed');
    assert.ok(d.logs.some((l) => /isolated Chromium context/.test(l.message)));
    assert.ok(d.logs.some((l) => /Blocked requests to other hosts: external\.example\.invalid/.test(l.message)), 'external request blocked');
    assert.ok(d.logs.some((l) => /Failure screenshot saved/.test(l.message)));

    const row = (await getDb().prepare('SELECT * FROM test_run_results WHERE id = ?').get(failed.id));
    assert.equal(row.status, 'FAILED');
    assert.ok(JSON.parse(row.logs_json).length > 0);
    if (storesFilesOnDisk()) {
      assert.ok(fs.existsSync(path.join(env.screenshotsDir, row.screenshot_file)));
    } else {
      const shot = await getDb().prepare('SELECT length(data) AS n FROM test_run_screenshots WHERE result_id = ?').get(failed.id);
      assert.ok(shot && Number(shot.n) > 0, 'screenshot stored in the database');
    }

    const png = await fetch(`${baseUrl}/test-results/${failed.id}/screenshot`);
    assert.equal(png.status, 200);
    assert.equal(png.headers.get('content-type'), 'image/png');
    const bytes = Buffer.from(await png.arrayBuffer());
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG');

    const passed = run.results.find((r) => r.testCaseId === ids.pass);
    assert.equal((await api(baseUrl, 'GET', `/test-results/${passed.id}/screenshot`)).status, 404);
    assert.equal((await api(baseUrl, 'GET', '/test-results/999999/screenshot')).status, 404);
    assert.equal((await api(baseUrl, 'GET', '/test-results/abc/screenshot')).status, 400);

    // A tampered stored file name is never served.
    (await getDb().prepare("UPDATE test_run_results SET screenshot_file = '../../testpilot.db' WHERE id = ?").run(passed.id));
    assert.equal((await api(baseUrl, 'GET', `/test-results/${passed.id}/screenshot`)).status, 404);

    const list = await api(baseUrl, 'GET', `/test-runs?projectId=${projectId}`);
    assert.equal(list.body.data[0].id, run.id);
    assert.equal((await api(baseUrl, 'GET', `/projects/${projectId}/test-runs`)).body.data.length, 1);
    assert.equal((await api(baseUrl, 'GET', '/test-runs/999999')).status, 404);
  });

  test('includeNotApproved records pending test cases without executing them; reports cover every test case', async () => {
    const pid = await seedProject(`${fixtureOrigin}/`);
    const pass = await seedTestCase(pid, 'Heading passes');
    const fail = await seedTestCase(pid, 'Checkout fails');
    const blocked = await seedTestCase(pid, 'Search for products', 'PENDING');
    const notApproved = await seedTestCase(pid, 'Pending heading passes', 'PENDING');
    const rejected = await seedTestCase(pid, 'Rejected heading passes', 'REJECTED');
    const reviewBefore = (await getDb().prepare('SELECT id, review_status FROM test_cases WHERE project_id = ? ORDER BY id').all(pid));

    const bad = await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: { includeNotApproved: 'yes' } });
    assert.equal(bad.status, 400);

    const start = await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: { includeNotApproved: true } });
    assert.equal(start.status, 202, JSON.stringify(start.body));
    assert.equal(start.body.data.total, 5);
    const done = await waitForRun(start.body.data.id);
    const by = Object.fromEntries(done.results.map((r) => [r.testCaseId, r]));
    assert.equal(by[pass].status, 'PASSED');
    assert.equal(by[fail].status, 'FAILED');
    assert.equal(by[blocked].status, 'BLOCKED');
    assert.match(by[blocked].reason, /Not applicable to Fixture.*Not executed \(review status: pending review\)/);
    assert.equal(by[notApproved].status, 'SKIPPED');
    assert.match(by[notApproved].reason, /pending review; only approved test cases run/);
    assert.equal(by[rejected].status, 'SKIPPED');
    for (const id of [blocked, notApproved, rejected]) {
      assert.equal(by[id].actualResult, 'Not executed.');
      assert.equal(by[id].scenarioId, null, 'never planned for the browser');
      const logs = (await api(baseUrl, 'GET', `/test-results/${by[id].id}`)).body.data.logs;
      assert.equal(logs.length, 0, 'no browser activity for test cases that were not approved');
    }
    assert.deepEqual([done.passed, done.failed, done.blocked, done.skipped], [1, 1, 1, 2]);
    assert.deepEqual((await getDb().prepare('SELECT id, review_status FROM test_cases WHERE project_id = ? ORDER BY id').all(pid)), reviewBefore, 'review status untouched');
    assert.deepEqual(done.results.map((r) => r.testCaseId), [pass, fail, blocked, notApproved, rejected], 'ordered by test case');

    // Latest execution status per test case, separate from review status.
    const latest = await api(baseUrl, 'GET', `/test-results/latest?projectId=${pid}`);
    assert.equal(latest.status, 200);
    assert.deepEqual(
      Object.fromEntries(latest.body.data.map((l) => [l.testCaseId, l.status])),
      { [pass]: 'PASSED', [fail]: 'FAILED', [blocked]: 'BLOCKED', [notApproved]: 'SKIPPED', [rejected]: 'SKIPPED' }
    );

    // CSV
    const csv = await fetch(`${baseUrl}/test-runs/${done.id}/report?format=csv`);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    assert.match(csv.headers.get('content-disposition'), new RegExp(`attachment; filename="testpilot-report-.*-run-${done.id}\\.csv"`));
    const csvText = await csv.text();
    const lines = csvText.replace(/^﻿/, '').trim().split('\r\n');
    assert.match(lines[0], /^Execution ID,Project,Target URL,Test Case ID,Title,Module,Review Status,Execution Status,Expected Result,Actual Result,Reason,Error Details/);
    assert.equal(lines.length, 6, 'header + 5 test cases');
    assert.ok(lines.some((l) => l.includes(`TC-${fail}`) && l.includes(',Failed,')));
    assert.ok(lines.some((l) => l.includes(`TC-${blocked}`) && l.includes(',Blocked,') && l.includes('Not applicable')));

    // XLSX: a valid zip with three sheets and the results.
    const xlsx = await fetch(`${baseUrl}/test-runs/${done.id}/report?format=xlsx`);
    assert.equal(xlsx.status, 200);
    const zipBytes = Buffer.from(await xlsx.arrayBuffer());
    const files = readZip(zipBytes);
    assert.ok(files['xl/workbook.xml'].includes('name="Summary"') && files['xl/workbook.xml'].includes('name="Test Cases"') && files['xl/workbook.xml'].includes('name="Execution Logs"'));
    assert.ok(files['xl/worksheets/sheet1.xml'].includes('Total test cases'));
    assert.ok(files['xl/worksheets/sheet2.xml'].includes(`TC-${fail}`) && files['xl/worksheets/sheet2.xml'].includes('Blocked'));
    assert.ok(files['xl/worksheets/sheet3.xml'].includes('isolated Chromium context'));

    // PDF: real PDF with the summary, every test case and the conclusion.
    const pdf = await fetch(`${baseUrl}/test-runs/${done.id}/report?format=pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    const pdfBytes = new Uint8Array(await pdf.arrayBuffer());
    assert.equal(Buffer.from(pdfBytes.subarray(0, 5)).toString(), '%PDF-');
    const { extractText, getDocumentProxy } = await import('unpdf');
    const { text } = await extractText(await getDocumentProxy(pdfBytes), { mergePages: true });
    for (const needle of ['TestPilot AI', `RUN-${done.id}`, 'Total test cases: 5', 'Final testing conclusion', `TC-${pass}`, `TC-${rejected}`, 'REASON BLOCKED', 'SCREENSHOT', 'Expected vs actual']) {
      assert.ok(text.includes(needle), `PDF contains ${needle}`);
    }

    assert.equal((await fetch(`${baseUrl}/test-runs/${done.id}/report?format=exe`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/test-runs/999999/report?format=pdf`)).status, 404);
  });

  test('a test case that stops being approved during the run is skipped', async () => {
    const pid = await seedProject(`${fixtureOrigin}/`);
    await seedTestCase(pid, 'Heading passes');
    const later = await seedTestCase(pid, 'Later heading passes');
    const start = await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: {} });
    assert.equal(start.status, 202);
    const reject = await api(baseUrl, 'POST', `/test-cases/${later}/reject`, { json: {} });
    assert.equal(reject.status, 200);
    const done = await waitForRun(start.body.data.id);
    const result = done.results.find((r) => r.testCaseId === later);
    assert.equal(result.status, 'SKIPPED');
    assert.match(result.reason, /no longer approved/);
    assert.equal(done.passed, 1);
  });

  test('cancelling a run skips the remaining test cases', async () => {
    const pid = await seedProject(`${fixtureOrigin}/`);
    for (let i = 0; i < 4; i++) await seedTestCase(pid, `Heading passes ${i}`);
    const start = await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: {} });
    const cancel = await api(baseUrl, 'POST', `/test-runs/${start.body.data.id}/cancel`);
    assert.equal(cancel.status, 200);
    const done = await waitForRun(start.body.data.id);
    assert.equal(done.status, 'cancelled');
    assert.ok(done.skipped >= 1);
    assert.ok(done.results.filter((r) => r.status === 'SKIPPED').every((r) => /cancelled/.test(r.reason)));
    assert.equal((await api(baseUrl, 'POST', `/test-runs/${done.id}/cancel`)).status, 409, 'finished runs cannot be cancelled');
  });

  test('if the browser cannot start, nothing is reported as passed', async () => {
    const pid = await seedProject(`${fixtureOrigin}/`);
    await seedTestCase(pid, 'Heading passes');
    setBrowserLauncherForTests(async () => {
      throw new Error('Executable does not exist at /fake/chrome');
    });
    try {
      const start = await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: {} });
      const done = await waitForRun(start.body.data.id);
      assert.equal(done.status, 'failed');
      assert.match(done.errorMessage, /browser could not start/);
      assert.equal(done.passed, 0);
      assert.equal(done.results[0].status, 'SKIPPED');
      assert.match(done.results[0].reason, /npx playwright install chromium/);
    } finally {
      setBrowserLauncherForTests(null);
    }
  });

  test('deleting a project removes its runs, results and screenshots', async () => {
    const folder = path.join(env.screenshotsDir, `project-${projectId}`);
    const onDisk = storesFilesOnDisk();
    const shots = async () => Number((await getDb().prepare('SELECT COUNT(*) AS n FROM test_run_screenshots s JOIN test_run_results x ON x.id = s.result_id WHERE x.run_id = ?').get(run.id)).n);
    if (onDisk) assert.ok(fs.existsSync(folder));
    else assert.ok((await shots()) > 0);
    const res = await api(baseUrl, 'DELETE', `/projects/${projectId}`);
    assert.equal(res.status, 200);
    if (onDisk) assert.equal(fs.existsSync(folder), false);
    else assert.equal(await shots(), 0);
    assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM test_runs WHERE project_id = ?').get(projectId)).n, 0);
    assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM test_run_results WHERE run_id = ?').get(run.id)).n, 0);
  });

  test('a run left "running" by a stopped server is marked failed on startup', async () => {
    const pid = await seedProject(`${fixtureOrigin}/`);
    const tc = await seedTestCase(pid, 'Heading passes');
    const t = now();
    const runId = Number((await getDb()
      .prepare(`INSERT INTO test_runs (project_id, status, browser, target_url, adapter_id, total, created_at, started_at)
                VALUES (?, 'running', 'chromium', ?, 'fixture', 1, ?, ?) RETURNING id`)
      .run(pid, `${fixtureOrigin}/`, t, t)).lastInsertRowid);
    await getDb()
      .prepare(`INSERT INTO test_run_results (run_id, test_case_id, position, status, title, expected_result) VALUES (?, ?, 1, 'QUEUED', 'x', 'y')`)
      .run(runId, tc);
    await closeDatabase();
    await initDatabase();
    const runRow = (await getDb().prepare('SELECT * FROM test_runs WHERE id = ?').get(runId));
    assert.equal(runRow.status, 'failed');
    assert.match(runRow.error_message, /Interrupted/);
    assert.equal(runRow.skipped, 1);
    assert.equal((await getDb().prepare('SELECT status FROM test_run_results WHERE run_id = ?').get(runId)).status, 'SKIPPED');
  });
});

describe('generic website checks in Chromium', () => {
  test('section and navigation names are read from the test case', async () => {
    assert.deepEqual(sectionNames('Scroll to verify Features and Install sections render properly'), ['Features', 'Install']);
    assert.deepEqual(sectionNames('the Pricing section is visible'), ['Pricing']);
    assert.equal(navigationTarget('Verify navigation to Settings screen'), 'Settings');
    assert.equal(navigationTarget('Open the About page'), 'About');
    assert.equal(navigationTarget('Verify BMI calculation'), null);
  });

  test('one approved test case: only that test case runs', async () => {
    const pid = await seedProject(`${siteOrigin}/`);
    const home = await seedTestCase(pid, 'Verify landing page loads Features and Install sections', 'APPROVED', {
      expected: 'Web components render correctly without layout overlap or broken assets.',
    });
    await seedTestCase(pid, 'Verify navigation to Settings screen');
    const start = await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: { testCaseIds: [home] } });
    assert.equal(start.status, 202, JSON.stringify(start.body));
    const done = await waitForRun(start.body.data.id);
    assert.equal(done.total, 1);
    const r = done.results[0];
    assert.equal(r.testCaseId, home);
    assert.equal(r.status, 'PASSED', JSON.stringify(r.checks));
    const labels = r.checks.map((c) => c.label);
    for (const label of ['The page loads (HTTP status below 400)', 'No script errors while loading', 'No broken images', 'No horizontal overflow at phone width (390 px)', 'The "Features" section is present', 'The "Install" section is present']) {
      assert.ok(labels.includes(label), label);
    }
  });

  test('several approved test cases: pass, navigation, not verifiable and not automatable', async () => {
    const pid = await seedProject(`${siteOrigin}/`);
    const nav = await seedTestCase(pid, 'Verify navigation to Settings screen');
    const missing = await seedTestCase(pid, 'Verify navigation to Diet screen');
    const partial = await seedTestCase(pid, 'Verify Home screen renders navigation and statistics', 'APPROVED', {
      expected: 'Home screen components such as StatCard and navigation links are visible.',
    });
    const bmi = await seedTestCase(pid, 'Verify BMI calculation result');
    const pending = await seedTestCase(pid, 'Verify landing page loads correctly', 'PENDING');
    const start = await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: {} });
    assert.equal(start.status, 202);
    const done = await waitForRun(start.body.data.id);
    const by = Object.fromEntries(done.results.map((x) => [x.testCaseId, x]));
    assert.equal(by[pending], undefined, 'pending test case is not run');
    assert.equal(by[nav].status, 'PASSED', JSON.stringify(by[nav].checks));
    assert.equal(by[missing].status, 'BLOCKED');
    assert.match(by[missing].reason, /No visible link named "Diet"/);
    assert.equal(by[partial].status, 'BLOCKED');
    assert.match(by[partial].reason, /StatCard/);
    assert.ok(by[partial].checks.some((c) => c.label === 'Navigation links are visible' && c.status === 'passed'));
    assert.equal(by[bmi].status, 'BLOCKED');
    assert.equal(by[bmi].scenarioId, 'website-feature-presence');
    assert.match(by[bmi].reason, /does not show "Fixture" anywhere/);
    assert.deepEqual([done.passed, done.failed, done.blocked], [1, 0, 3]);
  });

  test('sign-in form, invalid credentials, protected route and number field are really checked', async () => {
    const pid = await seedProject(`${siteOrigin}/login`);
    const form = await seedTestCase(pid, 'Verify Login page renders correctly with username and password fields', 'APPROVED', {
      module: 'Login',
      expected: 'Username field, password field, and login button are visible and properly aligned',
    });
    const bad = await seedTestCase(pid, 'Verify error handling on login with invalid credentials', 'APPROVED', {
      module: 'Login',
      expected: 'An appropriate error message is displayed and access is denied',
      testData: 'Username: wrong_user; Password: wrong_password',
    });
    const priv = await seedTestCase(pid, 'Verify access restriction to private routes without authentication', 'APPROVED', {
      module: 'PrivateRoute',
      expected: 'User is redirected to the login page',
      steps: ['Open /app directly in the browser address bar'],
    });
    const behind = await seedTestCase(pid, 'Verify Tax Receipt Form renders input fields', 'APPROVED', { module: 'TaxReceiptForm', expected: 'Fields are visible.' });
    const done = await waitForRun((await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: {} })).body.data.id);
    const by = Object.fromEntries(done.results.map((x) => [x.testCaseId, x]));
    assert.equal(by[form].status, 'PASSED', JSON.stringify(by[form].checks));
    assert.ok(by[form].checks.some((c) => /aligned/.test(c.label) && c.status === 'passed'));
    assert.equal(by[bad].status, 'PASSED', JSON.stringify(by[bad].checks));
    assert.match(by[bad].actualResult, /Invalid email or password/);
    assert.equal(by[priv].status, 'PASSED', JSON.stringify(by[priv].checks));
    assert.match(by[priv].actualResult, /\/login/);
    assert.equal(by[behind].status, 'BLOCKED');
    assert.match(by[behind].reason, /Not reachable without signing in/);

    // A CAPTCHA is never solved: the sign-in attempt is not made.
    const cp = await seedProject(`${siteOrigin}/captcha-login`);
    const cbad = await seedTestCase(cp, 'Verify error handling on login with invalid credentials', 'APPROVED', { module: 'Login' });
    const cdone = await waitForRun((await api(baseUrl, 'POST', `/projects/${cp}/test-runs`, { json: {} })).body.data.id);
    const cr = cdone.results.find((x) => x.testCaseId === cbad);
    assert.equal(cr.status, 'BLOCKED');
    assert.match(cr.reason, /requires a CAPTCHA/);

    // Number field: -50 is typed (not submitted) and rejected by min="0".
    const np = await seedProject(`${siteOrigin}/calc`);
    const num = await seedTestCase(np, 'Verify form validation for number fields with negative values', 'APPROVED', { module: 'NumberField', testData: 'Input: -50' });
    const missing = await seedTestCase(np, 'Verify Water tracker logs intake correctly', 'APPROVED', { module: 'WaterTracker' });
    const ndone = await waitForRun((await api(baseUrl, 'POST', `/projects/${np}/test-runs`, { json: {} })).body.data.id);
    const nby = Object.fromEntries(ndone.results.map((x) => [x.testCaseId, x]));
    assert.equal(nby[num].status, 'PASSED', JSON.stringify(nby[num].checks));
    assert.equal(nby[missing].status, 'BLOCKED');
    assert.match(nby[missing].reason, /does not show "Water Tracker"/);
  });

  test('a broken page fails with the observed problems and a screenshot', async () => {
    const pid = await seedProject(`${siteOrigin}/broken`);
    const id = await seedTestCase(pid, 'Verify home page loads correctly', 'APPROVED', { expected: 'The page renders with a responsive layout.' });
    const start = await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: {} });
    const done = await waitForRun(start.body.data.id);
    const r = done.results.find((x) => x.testCaseId === id);
    assert.equal(r.status, 'FAILED');
    const failed = r.checks.filter((c) => c.status === 'failed').map((c) => c.label);
    assert.ok(failed.includes('No script errors while loading'), failed.join());
    assert.ok(failed.includes('No broken requests to the site (assets, data)'), failed.join());
    assert.ok(failed.includes('No broken images'), failed.join());
    assert.ok(failed.includes('No horizontal overflow at desktop width (1280 px)'), failed.join());
    assert.match(r.errorDetails, /boom from the page/);
    assert.equal(r.hasScreenshot, true);
  });
});

describe('dashboard statistics (GET /api/dashboard)', () => {
  test('numbers match SQL over the stored records; projects are filtered without leaking', async () => {
    const seeded = await seedProject(`${siteOrigin}/`);
    await seedTestCase(seeded, 'Verify landing page loads correctly');
    await waitForRun((await api(baseUrl, 'POST', `/projects/${seeded}/test-runs`, { json: {} })).body.data.id);
    const db = getDb();
    const all = (await api(baseUrl, 'GET', '/dashboard')).body.data;
    const count = async (sql, ...a) => Number((await db.prepare(sql).get(...a)).n);
    assert.equal(all.projects.total, await count('SELECT COUNT(*) AS n FROM projects'));
    assert.equal(all.review.total, await count('SELECT COUNT(*) AS n FROM test_cases'));
    assert.equal(all.review.APPROVED, await count("SELECT COUNT(*) AS n FROM test_cases WHERE review_status = 'APPROVED'"));
    assert.equal(all.review.PENDING, await count("SELECT COUNT(*) AS n FROM test_cases WHERE review_status = 'PENDING'"));
    assert.equal(all.runs.total, await count('SELECT COUNT(*) AS n FROM test_runs'));
    for (const s of ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED']) {
      assert.equal(all.results[s], await count('SELECT COUNT(*) AS n FROM test_run_results WHERE status = ?', s), s);
    }
    assert.equal(all.results.passRateDenominator, all.results.PASSED + all.results.FAILED);
    // Per-project lists add up to the totals (no double counting).
    const sum = (k) => all.projects.list.reduce((t, p) => t + p[k], 0);
    assert.equal(sum('testCases'), all.review.total);
    assert.equal(sum('runs'), all.runs.total);
    assert.equal(sum('passed') + sum('failed') + sum('blocked') + sum('skipped'), all.results.PASSED + all.results.FAILED + all.results.BLOCKED + all.results.SKIPPED);

    // One project only: everything belongs to it.
    const pid = all.projects.list.find((p) => p.runs > 0).id;
    const one = (await api(baseUrl, 'GET', `/dashboard?projectId=${pid}`)).body.data;
    assert.equal(one.projects.total, 1);
    assert.equal(one.review.total, await count('SELECT COUNT(*) AS n FROM test_cases WHERE project_id = ?', pid));
    assert.equal(one.runs.total, await count('SELECT COUNT(*) AS n FROM test_runs WHERE project_id = ?', pid));
    assert.ok(one.history.every((r) => r.projectId === pid));
    assert.ok(one.activity.every((e) => e.projectId === pid));
    assert.equal(one.results.PASSED, await count("SELECT COUNT(*) AS n FROM test_run_results x JOIN test_runs r ON r.id = x.run_id WHERE r.project_id = ? AND x.status = 'PASSED'", pid));
    assert.ok(one.activity.some((e) => e.type === 'run-completed'));

    // Report downloads are logged as real activity.
    const runId = one.history.at(-1).id;
    assert.equal((await api(baseUrl, 'GET', `/test-runs/${runId}/report?format=csv`)).status, 200);
    const after = (await api(baseUrl, 'GET', `/dashboard?projectId=${pid}`)).body.data;
    assert.ok(after.activity.some((e) => e.type === 'report-generated' && e.runId === runId && e.detail.split(',').includes('csv')));

    assert.equal((await api(baseUrl, 'GET', '/dashboard?projectId=999999')).status, 404);
    assert.equal((await api(baseUrl, 'GET', '/dashboard?projectId=abc')).status, 400);
  });

  test('not-approved recordings are reported separately in runs', async () => {
    const pid = await seedProject(`${siteOrigin}/`);
    await seedTestCase(pid, 'Verify landing page loads correctly');
    await seedTestCase(pid, 'Verify BMI calculation result', 'PENDING');
    const done = await waitForRun((await api(baseUrl, 'POST', `/projects/${pid}/test-runs`, { json: { includeNotApproved: true } })).body.data.id);
    const listed = (await api(baseUrl, 'GET', `/test-runs?projectId=${pid}`)).body.data[0];
    assert.equal(listed.id, done.id);
    assert.equal(listed.notApprovedBlocked + listed.notApprovedSkipped, 1);
    assert.equal(done.results.filter((r) => r.notApproved).length, 1);
    const dash = (await api(baseUrl, 'GET', `/dashboard?projectId=${pid}`)).body.data;
    assert.equal(dash.results.notApproved, 1);
    assert.equal(dash.latest.testCasesWithResult, 1, 'the pending test case has no execution result');
    assert.equal(dash.latest.neverExecuted, 1);

    // A review action is visible on the next request (no caching): counts and activity change.
    const pendingId = done.results.find((r) => r.notApproved).testCaseId;
    const approve = await api(baseUrl, 'POST', `/test-cases/${pendingId}/approve`, { json: { projectId: pid } });
    assert.equal(approve.status, 200, JSON.stringify(approve.body));
    const after = (await api(baseUrl, 'GET', `/dashboard?projectId=${pid}`)).body.data;
    assert.equal(after.review.PENDING, dash.review.PENDING - 1);
    assert.equal(after.review.APPROVED, dash.review.APPROVED + 1);
    assert.ok(after.activity.some((e) => e.type === 'test-cases-approved'));
  });
});

describe('read-only Chromium check (GET /api/execution/status)', () => {
  const TABLES = ['projects', 'repository_analyses', 'documents', 'document_texts', 'test_generations', 'test_cases',
    'test_case_review_history', 'test_runs', 'test_run_results', 'report_exports'];
  const snapshot = async () => {
    const out = {};
    for (const t of TABLES) out[t] = Number((await getDb().prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).n);
    return out;
  };

  test('reports Chromium installed and launchable, opens no page, always closes the browser, writes nothing', async () => {
    resetChromiumCheckForTests();
    const { chromium } = await import('playwright');
    const spy = { launches: 0, contexts: 0, pages: 0, closed: 0 };
    setBrowserLauncherForTests(async (options) => {
      spy.launches++;
      const browser = await chromium.launch(options);
      const { newContext, newPage, close } = browser;
      browser.newContext = (...a) => (spy.contexts++, newContext.apply(browser, a));
      browser.newPage = (...a) => (spy.pages++, newPage.apply(browser, a));
      browser.close = (...a) => (spy.closed++, close.apply(browser, a));
      return browser;
    });
    try {
      const before = await snapshot();
      const res = await api(baseUrl, 'GET', '/execution/status');
      assert.equal(res.status, 200);
      const c = res.body.data.chromium;
      assert.equal(c.installed, true);
      assert.equal(c.launched, true);
      assert.match(c.version, /^\d+\.\d+/);
      assert.equal(c.error, null);
      assert.equal(c.cached, false);
      assert.ok(!Number.isNaN(Date.parse(c.checkedAt)));
      assert.deepEqual(spy, { launches: 1, contexts: 0, pages: 0, closed: 1 }, 'launched once, no context or page, closed');

      // Cached: a second request does not start another browser.
      const again = (await api(baseUrl, 'GET', '/execution/status')).body.data.chromium;
      assert.equal(again.cached, true);
      assert.equal(again.checkedAt, c.checkedAt);
      assert.equal(spy.launches, 1);

      assert.deepEqual(await snapshot(), before, 'no database rows created, changed or removed');
    } finally {
      setBrowserLauncherForTests(null);
      resetChromiumCheckForTests();
    }
  });

  test('a launch failure is reported (HTTP 200, launched: false) instead of failing the request', async () => {
    resetChromiumCheckForTests();
    setBrowserLauncherForTests(async () => {
      throw new Error("browserType.launch: Executable doesn't exist at /ms-playwright/chromium/chrome");
    });
    try {
      const res = await api(baseUrl, 'GET', '/execution/status');
      assert.equal(res.status, 200);
      const c = res.body.data.chromium;
      assert.equal(c.launched, false);
      assert.equal(c.version, null);
      assert.match(c.error, /Executable doesn't exist/);
    } finally {
      setBrowserLauncherForTests(null);
      resetChromiumCheckForTests();
    }
  });

  test('while a run is in progress no second browser is started', async () => {
    resetChromiumCheckForTests();
    let launched = 0;
    setBrowserLauncherForTests(async () => {
      launched++;
      throw new Error('must not launch');
    });
    const pid = await seedProject(`${fixtureOrigin}/`);
    const t = now();
    const runId = Number((await getDb()
      .prepare(`INSERT INTO test_runs (project_id, status, browser, target_url, adapter_id, total, created_at, started_at)
                VALUES (?, 'running', 'chromium', ?, 'fixture', 0, ?, ?) RETURNING id`)
      .run(pid, `${fixtureOrigin}/`, t, t)).lastInsertRowid);
    try {
      const data = (await api(baseUrl, 'GET', '/execution/status')).body.data;
      assert.equal(data.runInProgress, true);
      assert.equal(data.chromium.skipped, 'A test run is in progress.');
      assert.equal(launched, 0);
    } finally {
      await getDb().prepare('DELETE FROM test_runs WHERE id = ?').run(runId);
      setBrowserLauncherForTests(null);
      resetChromiumCheckForTests();
    }
  });
});

describe('SauceDemo compatibility rules (offline)', () => {
  // The 30 Gemini-generated demo test cases (module, title) and the expected decision.
  const CASES = [
    ['User Registration', 'Successful User Registration with Valid Details', 'block'],
    ['User Registration', 'Registration Error for Duplicate Email Address', 'block'],
    ['User Login and Logout', 'User Login with Valid Credentials', 'login-valid'],
    ['User Login and Logout', 'User Login with Invalid Credentials', 'login-invalid'],
    ['User Login and Logout', 'Account Lockout After Consecutive Failed Login Attempts', 'block'],
    ['User Login and Logout', 'User Logout and Browser Back Button Security Check', 'logout-back-button'],
    ['Homepage Navigation', 'Homepage Navigation via Store Logo', 'logo-navigation'],
    ['Homepage Navigation', 'Unknown Address Handling with Page Not Found', 'unknown-page'],
    ['Product Listing', 'Product Listing Display and Pagination', 'product-listing'],
    ['Product Listing', 'Out-of-Stock Product Status in Listing', 'block'],
    ['Product Search', 'Product Search Matching Names and Descriptions', 'block'],
    ['Product Search', 'Product Search with No Matches', 'block'],
    ['Product Search', 'Product Search Script Injection Safety', 'block'],
    ['Product Filtering and Sorting', 'Product Filtering by Price Range Validation', 'block'],
    ['Product Filtering and Sorting', 'Product Sorting by Price Low to High', 'product-sorting'],
    ['Product Details', 'Product Details View and Quantity Selector', 'product-details'],
    ['Add to Cart', 'Add to Cart Updates Badge and Consolidates Quantity', 'add-to-cart'],
    ['Add to Cart', 'Maximum Quantity Limit When Adding to Cart', 'block'],
    ['Remove from Cart', 'Remove Item from Cart and Empty Cart State', 'remove-from-cart'],
    ['Update Product Quantity', 'Update Product Quantity with Invalid Input', 'block'],
    ['Checkout', 'Checkout Access Guard for Guests', 'guest-access-guard'],
    ['Checkout', 'Checkout Order Totals and Free Shipping Calculation', 'checkout-totals'],
    ['Shipping Address Validation', 'Shipping Address Validation Required Fields', 'checkout-information-validation'],
    ['Payment Form Validation', 'Payment Card Luhn Check Validation', 'block'],
    ['Payment Form Validation', 'Payment Expiry Date Validation', 'block'],
    ['Order Confirmation', 'Order Confirmation Page and Cart Emptying', 'order-confirmation'],
    ['Order History', 'Order History Listing and Isolation', 'block'],
    ['Order History', 'Order History Empty State for New User', 'block'],
    ['Session Management', 'Session Timeout After Inactivity', 'block'],
    ['Homepage Navigation', 'Responsive Layout and Navigation Menu on Mobile Widths', 'mobile-menu'],
  ];

  test('each demo test case maps to the right scenario or is blocked with a reason', async () => {
    for (const [module, title, expected] of CASES) {
      const plan = planTestCase(saucedemo, { module, title });
      if (expected === 'block') {
        assert.equal(plan.action, 'block', title);
        assert.match(plan.reason, /^Not applicable to SauceDemo: /, title);
      } else {
        assert.equal(plan.scenario?.id, expected, title);
      }
    }
  });

  test('only https://www.saucedemo.com is accepted as the SauceDemo target', async () => {
    assert.ok(saucedemo.matchesUrl('https://www.saucedemo.com/'));
    for (const url of ['http://www.saucedemo.com/', 'https://saucedemo.com.evil.example/', 'https://evil.example/?saucedemo.com', 'not a url']) {
      assert.equal(saucedemo.matchesUrl(url), false, url);
    }
  });

  test('quoted phrases and outcome rules', async () => {
    assert.deepEqual(quotedPhrases("Shows 'Your cart is empty' and the user's name with a \"Continue shopping\" link."), ['Your cart is empty', 'Continue shopping']);
    assert.equal(summarizeOutcome([]).status, 'FAILED', 'no checks never passes');
    assert.equal(summarizeOutcome([{ status: 'passed' }, { status: 'unverifiable', label: 'x', actual: 'y' }]).status, 'BLOCKED');
    assert.equal(summarizeOutcome([{ status: 'passed' }, { status: 'failed', label: 'x' }]).status, 'FAILED');
    assert.equal(summarizeOutcome([{ status: 'passed', actual: 'ok' }]).status, 'PASSED');
  });
});
