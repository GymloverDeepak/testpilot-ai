// Runs the queued results of a test run with Playwright (Chromium).
//  - one browser per run, a new isolated browser context per test case;
//  - the browser may only contact the target origin (other requests are blocked);
//  - configurable action, navigation and per-test timeouts;
//  - a full-page screenshot is saved for every failed test;
//  - every result records its checks, logs, timing and errors in SQLite.
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

import env from '../config/env.js';
import * as runs from '../db/testRunRepository.js';
import * as testCases from '../db/testCaseRepository.js';
import { createTestContext, makeRedactor as makeRedact, quotedPhrases, summarizeOutcome } from './testContext.js';
import { captureSession, looksSignedOut, needsSignedInSession, restoreSessionStorage, signIn } from './authLogin.js';

let launchBrowser = (options) => chromium.launch(options);

/** Tests only: replace the browser launcher (e.g. to simulate a launch failure). Pass null to restore. */
export function setBrowserLauncherForTests(fn) {
  launchBrowser = fn || ((options) => chromium.launch(options));
}

const ANSI = /\u001b\[[0-9;]*m/g;
/** First lines of a Playwright error, without colors or stack. */
export function conciseError(error) {
  const text = String(error?.message || error || 'Unknown error').replace(ANSI, '');
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('at '))
    .slice(0, 3)
    .join(' ')
    .slice(0, 600);
}

const normalize = (text) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * One test case in "With Authentication" mode.
 *  - scenario.session 'guest': runs signed out (sign-in form, wrong password, protected page redirects);
 *  - scenario.session 'own': signs in by itself in its own context (successful sign-in test);
 *  - scenario.requiresAuth, or a test case whose preconditions need a signed-in user (needsSignedInSession):
 *    reuses the run's signed-in session. If the sign-in failed it is NOT executed (no session to use):
 *    BLOCKED with the sign-in diagnosis;
 *  - every other (public) test case runs signed out exactly like without authentication and does not
 *    depend on the sign-in at all (no sign-in is triggered for it).
 */
async function runWithAuthentication(browser, job, session) {
  const base = { config: session.config, secrets: session.secrets };
  const declared = job.scenario.session;
  if (declared === 'own') {
    return runOne(browser, { ...job, auth: { ...base, signIn: (page, t) => session.signInOn(page, (level, message) => t.addLog(level, message)) } });
  }
  const protectedTest = declared !== 'guest' && (job.scenario.requiresAuth || needsSignedInSession(job.testCase));
  if (!protectedTest) {
    return runOne(browser, { ...job, auth: { ...base, before: [['info', 'Authentication enabled: this test case does not need a signed-in user, so it runs signed out.']] } });
  }

  let state = await session.get();
  if (!state.ok) return notExecuted(session, state);
  let outcome = await runOne(browser, { ...job, auth: { ...base, session: state.session, before: session.introLogs(), detectSignOut: true } });
  if (outcome.status !== 'PASSED' && outcome.signedOut && session.expire()) {
    // The site signed us out during the run (expired session): sign in again once and retry.
    state = await session.get();
    if (!state.ok) return notExecuted(session, state);
    const intro = [['warn', 'The signed-in session had expired (the login page was shown); signed in again and retried this test once.'], ...session.introLogs()];
    outcome = await runOne(browser, { ...job, auth: { ...base, session: state.session, before: intro, detectSignOut: true } });
  }
  return outcome;
}

/** A protected test case when signing in failed: not executed, BLOCKED with the diagnosis. */
function notExecuted(session, failure) {
  const redact = makeRedact(session.secrets);
  const logs = [...session.introLogs(), ['error', `Sign-in failed (${failure.kind}, ${failure.phase || 'before-submit'}): ${failure.message}`], ['warn', 'Not executed: this test case needs a signed-in user and no signed-in session exists.']]
    .map(([level, message]) => ({ at: 0, level, message: redact(message) }));
  return {
    status: 'BLOCKED',
    actualResult: 'Not executed.',
    reason: redact(`Not executed: this test case needs a signed-in user, and signing in failed: ${failure.message}`),
    checks: [],
    logs,
    durationMs: 0,
    endedAt: new Date().toISOString(),
  };
}

/** Relative screenshot path for one result: project-<id>/run-<id>/result-<id>.png */
export const screenshotFileFor = (projectId, runId, resultId) => `project-${projectId}/run-${runId}/result-${resultId}.png`;

class TestTimeoutError extends Error {}

/**
 * Runs one test case in a new isolated context.
 * `auth` (only in "With Authentication" mode): { config, secrets, session, before, signIn, detectSignOut }
 *  - session: { storageState, sessionEntries } of the run's sign-in, reused instead of signing in again;
 *  - secrets: values redacted from every log, result and error; screenshots mask them.
 * Without `auth` the behaviour is exactly the original one.
 */
async function runOne(browser, { adapter, scenario, testCase, targetUrl, settings, screenshotFile, auth = null }) {
  const origin = adapter.origin(targetUrl);
  const t = createTestContext(testCase, origin, auth ? { secrets: auth.secrets } : undefined);
  t.targetUrl = targetUrl; // the project's application URL (may include a path)
  const started = Date.now();
  const blockedHosts = new Map();
  if (auth) {
    // Public login settings only (no user ID or password) for scenarios.
    t.auth = { ...auth.config, signedIn: Boolean(auth.session) };
    if (auth.signIn) t.signIn = (page) => auth.signIn(page, t);
    for (const [level, message] of auth.before || []) t.addLog(level, message);
  }

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    acceptDownloads: false,
    serviceWorkers: 'block',
    ...(auth?.session ? { storageState: auth.session.storageState } : {}),
  });
  if (auth?.session) await restoreSessionStorage(context, origin, auth.session.sessionEntries);
  context.setDefaultTimeout(settings.actionTimeoutMs);
  context.setDefaultNavigationTimeout(settings.navigationTimeoutMs);
  await context.route('**/*', (route) => {
    const url = route.request().url();
    let requestOrigin = null;
    try {
      requestOrigin = new URL(url).origin;
    } catch {
      /* unparsable URL: blocked below */
    }
    if (requestOrigin === origin || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    const host = requestOrigin ? new URL(url).host : 'unknown';
    blockedHosts.set(host, (blockedHosts.get(host) || 0) + 1);
    return route.abort('blockedbyclient');
  });

  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/ERR_BLOCKED_BY_CLIENT/.test(msg.text())) t.warn(`Browser console error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => t.warn(`Page script error: ${conciseError(err)}`));
  page.on('dialog', (dialog) => dialog.dismiss().catch(() => {}));

  t.step(`Scenario "${scenario.title}": ${scenario.verifies}`);
  t.step(`New isolated Chromium context; only ${origin} may be contacted. Timeouts: action ${settings.actionTimeoutMs} ms, navigation ${settings.navigationTimeoutMs} ms, test ${settings.testTimeoutMs} ms.`);

  let failure = null;
  let timer;
  try {
    const running = scenario.run(page, t);
    running.catch(() => {}); // after a timeout the scenario rejects when the context closes
    await Promise.race([
      running,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new TestTimeoutError(`Test timed out after ${settings.testTimeoutMs} ms.`)), settings.testTimeoutMs);
      }),
    ]);
    // Messages quoted in the expected result must be visible at the end of the scenario.
    const phrases = quotedPhrases(testCase.expectedResult);
    if (phrases.length) {
      const body = normalize(await page.locator('body').innerText({ timeout: 5000 }).catch(() => ''));
      for (const phrase of phrases) {
        const shown = body.includes(normalize(phrase));
        t.check(`The text "${phrase}" is shown`, shown, shown ? 'Shown on the page.' : 'Not shown on the page.');
      }
    }
  } catch (error) {
    failure = error;
  } finally {
    clearTimeout(timer);
  }

  if (blockedHosts.size) {
    t.step(`Blocked requests to other hosts: ${[...blockedHosts].map(([host, n]) => `${host} (${n})`).join(', ')}`);
  }

  // Shared session only: did the site sign us out (session expired)? Checked before the context closes.
  const signedOut = auth?.detectSignOut ? await looksSignedOut(page, auth.config).catch(() => false) : false;

  let outcome;
  if (failure) {
    const message = t.redact(conciseError(failure));
    t.error(`Execution stopped: ${message}`);
    const partial = t.checks.map((c) => c.actual).filter(Boolean).join(' ');
    outcome = {
      status: 'FAILED',
      actualResult: t.redact(`${partial ? `${partial} ` : ''}Execution stopped: ${message}`),
      errorDetails: [
        ...t.checks.filter((c) => c.status === 'failed').map((c) => `${c.label}: ${c.actual || 'not met'}`),
        message,
      ].join('\n'),
    };
  } else {
    outcome = summarizeOutcome(t.checks);
  }

  if (outcome.status === 'FAILED') {
    try {
      const file = path.join(env.screenshotsDir, screenshotFile);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await page.screenshot({ path: file, fullPage: true, timeout: 10000, ...(auth ? { mask: await credentialMask(page, auth.secrets) } : {}) });
      outcome.screenshotFile = screenshotFile;
      t.step('Failure screenshot saved.');
    } catch (error) {
      t.warn(`Screenshot could not be saved: ${conciseError(error)}`);
    }
  }
  await context.close().catch(() => {});

  return { ...outcome, checks: t.checks, logs: t.logs, signedOut, durationMs: Date.now() - started, endedAt: new Date().toISOString() };
}

/** Locators to black out in a screenshot: password fields and any field holding a credential. */
async function credentialMask(page, secrets) {
  await page
    .evaluate((values) => {
      for (const el of document.querySelectorAll('input, textarea')) {
        if (el.type === 'password' || values.includes(el.value)) el.setAttribute('data-testpilot-secret', '');
      }
      // Text the site itself shows, e.g. "Welcome, alice@example.com" or an error echoing the user ID.
      const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (values.some((v) => node.nodeValue.includes(v))) node.parentElement?.setAttribute('data-testpilot-secret', '');
      }
    }, secrets)
    .catch(() => {});
  return [page.locator('[data-testpilot-secret]'), page.locator('input[type=password]')];
}

/**
 * Executes every queued result of a run, in order. Never throws: problems are
 * recorded on the run and its results.
 */
/**
 * "With Authentication" mode: one sign-in per run, in its own context, whose cookies,
 * localStorage and sessionStorage are reused by the test cases (kept in memory only,
 * never shared with another run or project). A failed sign-in is not retried, so the
 * account is not locked out; an expired session is renewed at most MAX_SIGN_INS times.
 */
const MAX_SIGN_INS = 3;

function createAuthSession(browser, { adapter, targetUrl, settings, auth }) {
  const origin = adapter.origin(targetUrl);
  const secrets = [auth.username, auth.password].filter(Boolean);
  const config = {
    loginUrl: auth.loginUrl,
    usernameSelector: auth.usernameSelector,
    passwordSelector: auth.passwordSelector,
    submitSelector: auth.submitSelector,
    successCheck: auth.successCheck,
  };
  const verifyTimeoutMs = Math.min(settings.navigationTimeoutMs, 20000);
  let current = null; // { ok, session?, kind?, message?, logs, at }
  let signIns = 0;
  let shownLogs = false;

  /** Signs in on a page of an existing context, logging through `log`. */
  const signInOn = (page, log) => signIn(page, auth, { log, actionTimeoutMs: settings.actionTimeoutMs, verifyTimeoutMs, fallbackUrl: targetUrl });

  async function signInFresh() {
    signIns += 1;
    const logs = [];
    const log = (level, message) => logs.push([level, message]);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: false, serviceWorkers: 'block' });
    context.setDefaultTimeout(settings.actionTimeoutMs);
    context.setDefaultNavigationTimeout(settings.navigationTimeoutMs);
    await context.route('**/*', (route) => {
      const url = route.request().url();
      let requestOrigin = null;
      try {
        requestOrigin = new URL(url).origin;
      } catch {
        /* blocked */
      }
      return requestOrigin === origin || url.startsWith('data:') || url.startsWith('blob:') ? route.continue() : route.abort('blockedbyclient');
    });
    try {
      const page = await context.newPage();
      page.on('dialog', (dialog) => dialog.dismiss().catch(() => {}));
      let timer;
      const result = await Promise.race([
        signInOn(page, log),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ ok: false, kind: 'environment', message: `Signing in took longer than ${settings.testTimeoutMs} ms.` }), settings.testTimeoutMs);
        }),
      ]).finally(() => clearTimeout(timer));
      if (!result.ok) return { ...result, logs };
      return { ok: true, session: await captureSession(context, page, origin), logs, at: new Date().toISOString() };
    } catch (error) {
      return { ok: false, kind: 'environment', message: `Signing in failed: ${conciseError(error)}`, logs };
    } finally {
      await context.close().catch(() => {});
    }
  }

  return {
    config,
    secrets,
    /** The run's signed-in session, signing in on first use only. */
    async get() {
      if (!current) {
        current = auth.problem
          ? { ok: false, kind: 'config', phase: 'before-submit', message: auth.problem, logs: [] }
          : await signInFresh();
        shownLogs = false;
      }
      return current;
    },
    /** Log lines to put in front of a test: the sign-in steps once, then a reuse note. */
    introLogs() {
      if (!current) return [];
      if (!shownLogs) {
        shownLogs = true;
        return [['info', `Authentication enabled: signing in once for this run (sign-in ${signIns}).`], ...current.logs];
      }
      return current.ok ? [['info', `Authentication enabled: reusing the signed-in session from ${current.at} (no new sign-in).`]] : [];
    },
    /** Drops an expired session; returns false when no further sign-in is allowed. */
    expire() {
      if (signIns >= MAX_SIGN_INS) return false;
      current = null;
      return true;
    },
    /** For scenarios that test the sign-in itself (own context, own sign-in). */
    signInOn,
  };
}

export async function executeRun(runId, { adapter, scenarios, settings, auth = null }) {
  const run = runs.findRun(runId);
  let browser = null;
  try {
    browser = await launchBrowser({ headless: settings.headless });
  } catch (error) {
    // Keep the reason short: Playwright appends the full launch command line after "Browser logs:".
    const detail = conciseError(error).split(/Browser logs:|Call log:/)[0].trim();
    const missing = /Executable doesn't exist|Executable does not exist|playwright install/i.test(String(error?.message));
    const message = `The browser could not start: ${detail}`;
    console.error(`[execution] run ${runId}: ${message}`);
    runs.skipUnfinished(runId, `Not executed: ${message}${missing ? ' Install Chromium with "npx playwright install chromium" in server/.' : ''}`);
    runs.finishRun(runId, 'failed', message);
    return;
  }

  let cancelled = false;
  const session = auth ? createAuthSession(browser, { adapter, targetUrl: run.targetUrl, settings, auth }) : null;
  try {
    for (const queued of runs.findQueuedResults(runId)) {
      if (runs.isCancelRequested(runId)) {
        cancelled = true;
        break;
      }
      // Re-check right before execution: only test cases that are still APPROVED run.
      const testCase = testCases.findTestCase(queued.testCaseId);
      if (!testCase || testCase.reviewStatus !== 'APPROVED') {
        runs.finishResult(queued.id, runId, {
          status: 'SKIPPED',
          reason: 'Not executed: the test case is no longer approved.',
          actualResult: 'Not executed.',
          logs: [{ at: 0, level: 'warn', message: `Review status is ${testCase?.reviewStatus || 'missing'}; only approved test cases run.` }],
        });
        continue;
      }
      const scenario = scenarios.get(queued.scenarioId);
      runs.markResultRunning(queued.id);
      let outcome;
      const job = { adapter, scenario, testCase, targetUrl: run.targetUrl, settings, screenshotFile: screenshotFileFor(run.projectId, runId, queued.id) };
      try {
        outcome = session ? await runWithAuthentication(browser, job, session) : await runOne(browser, job);
      } catch (error) {
        // Context creation or another infrastructure problem (not a test failure of the app).
        outcome = { status: 'FAILED', actualResult: 'Execution could not start.', errorDetails: conciseError(error), logs: [{ at: 0, level: 'error', message: conciseError(error) }] };
      }
      runs.finishResult(queued.id, runId, outcome);
    }
    if (cancelled) runs.skipUnfinished(runId, 'Not executed: the run was cancelled.');
    runs.finishRun(runId, cancelled ? 'cancelled' : 'completed');
  } catch (error) {
    const message = conciseError(error);
    console.error(`[execution] run ${runId} failed: ${message}`);
    runs.skipUnfinished(runId, `Not executed: the run stopped because of an error (${message}).`);
    runs.finishRun(runId, 'failed', message);
  } finally {
    await browser.close().catch(() => {});
  }
}
