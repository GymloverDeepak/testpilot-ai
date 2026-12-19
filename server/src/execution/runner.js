// Runs the queued results of a test run with Playwright (Chromium).
//  - one browser per run, a new isolated browser context per test case;
//  - the browser may only contact the target origin (other requests are blocked);
//  - configurable action, navigation and per-test timeouts;
//  - a full-page screenshot is saved for every failed test (in the database);
//  - every result records its checks, logs, timing and errors in the database.
import fs from 'node:fs';
import { chromium } from 'playwright';

import * as runs from '../db/testRunRepository.js';
import * as testCases from '../db/testCaseRepository.js';
import { createTestContext, quotedPhrases, summarizeOutcome } from './testContext.js';

// --disable-dev-shm-usage: containers (e.g. Render) often have a tiny /dev/shm, which crashes Chromium.
const CHROMIUM_ARGS = ['--disable-dev-shm-usage'];
const defaultLauncher = (options) => chromium.launch({ ...options, args: CHROMIUM_ARGS });
let launchBrowser = defaultLauncher;

/** Tests only: replace the browser launcher (e.g. to simulate a launch failure). Pass null to restore. */
export function setBrowserLauncherForTests(fn) {
  launchBrowser = fn || defaultLauncher;
}

/**
 * Read-only browser check: is the Chromium executable present, and does it start?
 * Launches headless Chromium only to read its version, opens no page and no website,
 * and always closes the browser. Never touches the database.
 */
export async function probeChromium() {
  let installed = false;
  try {
    installed = fs.existsSync(chromium.executablePath());
  } catch {
    installed = false;
  }
  let browser;
  try {
    browser = await launchBrowser({ headless: true, timeout: 30000 });
    return { installed, launched: true, version: browser.version(), error: null };
  } catch (err) {
    return { installed, launched: false, version: null, error: conciseError(err) };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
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

/** Screenshot name recorded for one result: project-<id>/run-<id>/result-<id>.png (the image is stored in the database). */
export const screenshotFileFor = (projectId, runId, resultId) => `project-${projectId}/run-${runId}/result-${resultId}.png`;

class TestTimeoutError extends Error {}

async function runOne(browser, { adapter, scenario, testCase, targetUrl, settings, screenshotFile }) {
  const origin = adapter.origin(targetUrl);
  const t = createTestContext(testCase, origin);
  t.targetUrl = targetUrl; // the project's application URL (may include a path)
  const started = Date.now();
  const blockedHosts = new Map();

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    acceptDownloads: false,
    serviceWorkers: 'block',
  });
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

  let outcome;
  if (failure) {
    const message = conciseError(failure);
    t.error(`Execution stopped: ${message}`);
    const partial = t.checks.map((c) => c.actual).filter(Boolean).join(' ');
    outcome = {
      status: 'FAILED',
      actualResult: `${partial ? `${partial} ` : ''}Execution stopped: ${message}`,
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
      const data = await page.screenshot({ fullPage: true, timeout: 10000, type: 'png' });
      outcome.screenshot = { data, contentType: 'image/png' };
      outcome.screenshotFile = screenshotFile;
      t.step('Failure screenshot saved.');
    } catch (error) {
      t.warn(`Screenshot could not be saved: ${conciseError(error)}`);
    }
  }
  await context.close().catch(() => {});

  return { ...outcome, checks: t.checks, logs: t.logs, durationMs: Date.now() - started, endedAt: new Date().toISOString() };
}

/**
 * Executes every queued result of a run, in order. Never throws: problems are
 * recorded on the run and its results.
 */
export async function executeRun(runId, { adapter, scenarios, settings }) {
  const run = await runs.findRun(runId);
  let browser = null;
  try {
    browser = await launchBrowser({ headless: settings.headless });
  } catch (error) {
    // Keep the reason short: Playwright appends the full launch command line after "Browser logs:".
    const detail = conciseError(error).split(/Browser logs:|Call log:/)[0].trim();
    const missing = /Executable doesn't exist|Executable does not exist|playwright install/i.test(String(error?.message));
    const message = `The browser could not start: ${detail}`;
    console.error(`[execution] run ${runId}: ${message}`);
    await runs.skipUnfinished(runId, `Not executed: ${message}${missing ? ' Install Chromium with "npx playwright install chromium" in server/.' : ''}`);
    await runs.finishRun(runId, 'failed', message);
    return;
  }

  let cancelled = false;
  try {
    for (const queued of await runs.findQueuedResults(runId)) {
      if (await runs.isCancelRequested(runId)) {
        cancelled = true;
        break;
      }
      // Re-check right before execution: only test cases that are still APPROVED run.
      const testCase = await testCases.findTestCase(queued.testCaseId);
      if (!testCase || testCase.reviewStatus !== 'APPROVED') {
        await runs.finishResult(queued.id, runId, {
          status: 'SKIPPED',
          reason: 'Not executed: the test case is no longer approved.',
          actualResult: 'Not executed.',
          logs: [{ at: 0, level: 'warn', message: `Review status is ${testCase?.reviewStatus || 'missing'}; only approved test cases run.` }],
        });
        continue;
      }
      const scenario = scenarios.get(queued.scenarioId);
      await runs.markResultRunning(queued.id);
      let outcome;
      try {
        outcome = await runOne(browser, {
          adapter,
          scenario,
          testCase,
          targetUrl: run.targetUrl,
          settings,
          screenshotFile: screenshotFileFor(run.projectId, runId, queued.id),
        });
      } catch (error) {
        // Context creation or another infrastructure problem (not a test failure of the app).
        outcome = { status: 'FAILED', actualResult: 'Execution could not start.', errorDetails: conciseError(error), logs: [{ at: 0, level: 'error', message: conciseError(error) }] };
      }
      await runs.finishResult(queued.id, runId, outcome);
    }
    if (cancelled) await runs.skipUnfinished(runId, 'Not executed: the run was cancelled.');
    await runs.finishRun(runId, cancelled ? 'cancelled' : 'completed');
  } catch (error) {
    const message = conciseError(error);
    console.error(`[execution] run ${runId} failed: ${message}`);
    await runs.skipUnfinished(runId, `Not executed: the run stopped because of an error (${message}).`).catch(() => {});
    await runs.finishRun(runId, 'failed', message).catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }
}
