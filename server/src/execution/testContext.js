// Per-test helper given to automation scenarios: step logging, individual checks
// and the final outcome. A test only passes when every check was actually
// evaluated in the browser and passed; anything that could not be verified on the
// target keeps it from passing.

const MAX_LOG_ENTRIES = 300;
const MAX_MESSAGE = 500;

const clipText = (text, max = MAX_MESSAGE) => {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

/**
 * Returns a function that replaces every occurrence of the given secrets (and their
 * URL-encoded forms) with "[hidden]". With no secrets it returns text unchanged.
 */
export function makeRedactor(secrets = []) {
  const values = [...new Set(secrets.filter((s) => typeof s === 'string' && s.length >= 3).flatMap((s) => [s, encodeURIComponent(s)]))].sort(
    (a, b) => b.length - a.length
  );
  if (!values.length) return (text) => text;
  return (text) => {
    let out = String(text ?? '');
    for (const value of values) out = out.split(value).join('[hidden]');
    return out;
  };
}

/** Phrases quoted in an expected result, e.g. "the message 'Your cart is empty' is shown". */
export function quotedPhrases(text) {
  const phrases = [];
  const pattern = /(?<![\p{L}\p{N}])['"‘“]([^'"‘’“”\n]{2,100}?)['"’”](?![\p{L}\p{N}])/gu;
  for (const match of String(text || '').matchAll(pattern)) {
    const phrase = match[1].trim();
    if (phrase && !phrases.includes(phrase)) phrases.push(phrase);
  }
  return phrases;
}

/**
 * @param {object} testCase  the approved test case being executed (API shape)
 * @param {string} baseUrl   target origin, e.g. https://www.saucedemo.com
 */
export function createTestContext(testCase, baseUrl, { secrets = [] } = {}) {
  const started = Date.now();
  const logs = [];
  const checks = [];
  // "With Authentication": configured credentials are replaced in every recorded message.
  const redact = makeRedactor(secrets);
  const clip = (text, max) => clipText(redact(text), max);
  const expected = String(testCase.expectedResult || '');
  // Verification steps ("Verify ... shows the order number") are expectations too.
  const steps = Array.isArray(testCase.testSteps) ? testCase.testSteps.join('\n') : '';
  const testData = String(testCase.testData || '');

  const log = (level, message) => {
    if (logs.length < MAX_LOG_ENTRIES) logs.push({ at: Date.now() - started, level, message: clip(message) });
    else if (logs.length === MAX_LOG_ENTRIES) logs.push({ at: Date.now() - started, level: 'warn', message: 'Log limit reached; later entries omitted.' });
  };

  return {
    baseUrl,
    testCase,
    expected,
    testData,
    logs,
    checks,
    redact,
    /** Appends an already-recorded log entry (e.g. from the run's shared sign-in), redacted. */
    addLog: (level, message) => log(level, message),
    /** True when the expected result or a test step mentions this (case-insensitive regex). */
    expects: (pattern) => pattern.test(expected) || pattern.test(steps),
    /** True when the test data mentions this. */
    hasData: (pattern) => pattern.test(testData),
    step: (message) => log('info', message),
    note: (message) => log('info', `Note: ${message}`),
    warn: (message) => log('warn', message),
    error: (message) => log('error', message),
    /** Records one verified expectation. */
    check(label, passed, actual = '') {
      checks.push({ label: clip(label, 200), status: passed ? 'passed' : 'failed', actual: clip(actual) });
      log(passed ? 'info' : 'error', `${passed ? 'PASS' : 'FAIL'}: ${label}${actual ? ` (${clip(actual, 200)})` : ''}`);
      return passed;
    },
    /** Records an expectation that cannot be checked on this target (keeps the test from passing). */
    unverifiable(label, why) {
      checks.push({ label: clip(label, 200), status: 'unverifiable', actual: clip(why) });
      log('warn', `NOT VERIFIABLE: ${label} (${clip(why, 200)})`);
    },
  };
}

/**
 * Final status from the recorded checks:
 * FAILED if any check failed, BLOCKED if some expectation could not be verified,
 * PASSED only when there is at least one check and all of them passed.
 */
export function summarizeOutcome(checks) {
  const failed = checks.filter((c) => c.status === 'failed');
  const unverifiable = checks.filter((c) => c.status === 'unverifiable');
  const actual = checks.map((c) => c.actual).filter(Boolean).join(' ');
  if (!checks.length) {
    return { status: 'FAILED', actualResult: 'No expectation was checked.', errorDetails: 'The automation scenario recorded no checks.' };
  }
  if (failed.length) {
    return {
      status: 'FAILED',
      actualResult: actual,
      errorDetails: failed.map((c) => `${c.label}: ${c.actual || 'not met'}`).join('\n'),
    };
  }
  if (unverifiable.length) {
    return {
      status: 'BLOCKED',
      actualResult: actual,
      reason: `Partly verified. Not verifiable on the target: ${unverifiable.map((c) => `${c.label} (${c.actual})`).join('; ')}`,
    };
  }
  return { status: 'PASSED', actualResult: actual };
}
