// Signs in to the application under test with a project's configured credentials
// ("With Authentication" mode only). Never logs, returns or screenshots the
// credentials: log lines say "(hidden)", and the runner redacts them from every
// message as a second line of defence.
//
// Result: { ok: true, url } or { ok: false, kind, phase, message } where kind is
//   'rejected'    - credentials submitted and the website refused them WITH a verified error message;
//   'failed'      - credentials submitted, the login form went away, but the configured success check was not met;
//   'unconfirmed' - credentials submitted, the login form is still shown, but no error message could be verified;
//   'config'      - missing/unreadable credentials, a selector or Login URL that does not work;
//   'environment' - login page unreachable, HTTP 5xx (before or after submitting), or a CAPTCHA.
// and phase is 'before-submit' or 'after-submit' (diagnostics: where the problem happened).
// Only 'rejected' and 'failed' are assertions about the application (a sign-in test FAILS);
// everything else means sign-in could not be checked (BLOCKED).

const USER_FIELDS = [
  'input[autocomplete=username]:visible',
  'input[type=email]:visible',
  'input[name*=user i]:visible',
  'input[name*=email i]:visible',
  'input[name*=login i]:visible',
  'input[id*=user i]:visible',
  'input[id*=email i]:visible',
  'input[type=text]:visible',
  'input:not([type]):visible',
  'input[type=tel]:visible',
];
// Wording of sign-in error messages (e.g. ParaBank: "The username and password could not be verified.").
export const SIGN_IN_ERROR_TEXT =
  /invalid|incorrect|wrong|failed|error|not (found|match|valid|recogni[sz]ed|verified)|could not be (verified|found|authenticated)|unable to (log|sign)|does not match|unknown (user|account|e-?mail)|try again|denied|locked/i;
const ERROR_ELEMENTS = '[role=alert], [aria-live=assertive], .error, .errors, .alert-danger, .alert-error, .invalid-feedback, .text-danger, .form-error, .login-error, [class*="error" i]';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (error) => String(error?.message || error).replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0].slice(0, 200);
const isSelectorSyntaxError = (error) => /(Unexpected token|Unknown engine|is not a valid selector|Failed to parse|selector)/i.test(short(error)) && !/Timeout/i.test(short(error));
const pathOf = (url) => {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search ? '?…' : ''}`; // query strings may carry form values: never logged
  } catch {
    return 'unknown address';
  }
};

/** True when the success check looks like a URL or path rather than a selector. */
export const isUrlCheck = (check) => /^(https?:\/\/|\/)/i.test(String(check || ''));

/** Path of the configured success URL (e.g. "/dashboard"), or null for selectors. */
export function successPath(auth) {
  if (!isUrlCheck(auth?.successCheck)) return null;
  try {
    return new URL(auth.successCheck, auth.loginUrl).pathname;
  } catch {
    return null;
  }
}

function urlMatches(current, check, loginUrl) {
  try {
    const target = new URL(check, loginUrl);
    const now = new URL(current);
    if (now.origin !== target.origin) return false;
    if (target.search && now.search !== target.search) return false;
    const path = target.pathname.replace(/\/+$/, '');
    return now.pathname === target.pathname || (path !== '' && (now.pathname === path || now.pathname.startsWith(`${path}/`)));
  } catch {
    return false;
  }
}

async function firstVisible(page, selectors) {
  for (const selector of selectors) {
    const loc = page.locator(selector).first();
    if (await loc.count()) return loc;
  }
  return null;
}

/** A configured selector (must become visible) or the auto-detected field. */
async function field(page, selector, label, timeoutMs, detect) {
  if (selector) {
    const loc = page.locator(selector).first();
    try {
      await loc.waitFor({ state: 'visible', timeout: timeoutMs });
      return { loc };
    } catch (error) {
      return {
        problem: isSelectorSyntaxError(error)
          ? `The ${label} selector "${selector}" is not a valid selector.`
          : `The ${label} selector "${selector}" matched no visible element on ${page.url()}.`,
      };
    }
  }
  return detect();
}

const captchaOnPage = (page) =>
  page
    .evaluate(() => {
      const iframe = [...document.querySelectorAll('iframe')].find((f) => /recaptcha|hcaptcha|turnstile|captcha/i.test(f.src || ''));
      if (iframe) return 'an embedded CAPTCHA widget';
      const el = [...document.querySelectorAll('label, input, p, span, div')].find(
        (n) => n.children.length === 0 && /captcha/i.test(`${n.textContent || ''} ${n.getAttribute?.('placeholder') || ''}`)
      );
      return el ? 'a CAPTCHA question' : '';
    })
    .catch(() => '');

/** Visible password fields on the page (0 once signed in on most sites). */
export const visiblePasswordFields = (page) => page.locator('input[type=password]:visible').count().catch(() => 0);

/** Visible page text, line by line (used to tell new messages from text that was already there). */
export const pageLines = (page) =>
  page
    .locator('body')
    .innerText({ timeout: 5000 })
    .then((text) => text.split('\n').map((l) => l.trim()).filter(Boolean))
    .catch(() => []);

/**
 * A sign-in error message that appeared after submitting: a visible error/alert element, or a
 * new line of text with typical wording. Text already on the page before submitting does not count.
 * Returns '' when no message can be verified.
 */
export async function verifiedErrorMessage(page, linesBefore = []) {
  return page
    .evaluate(
      ({ selector, source, before }) => {
        const pattern = new RegExp(source, 'i');
        const old = new Set(before);
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        };
        const fromElements = [...document.querySelectorAll(selector)]
          .filter(visible)
          .map((n) => (n.innerText || '').trim())
          .find((text) => text && text.length < 300 && !old.has(text) && pattern.test(text));
        if (fromElements) return fromElements;
        return (document.body?.innerText || '').split('\n').map((l) => l.trim()).find((l) => l.length < 200 && !old.has(l) && pattern.test(l)) || '';
      },
      { selector: ERROR_ELEMENTS, source: SIGN_IN_ERROR_TEXT.source, before: linesBefore }
    )
    .catch(() => '');
}

/** A visible "Log out" / "Sign out" control: evidence of a signed-in page. */
export const signedInIndicator = async (page) =>
  (await page
    .locator('a:visible, button:visible, [role=button]:visible, [role=menuitem]:visible')
    .filter({ hasText: /^\s*(log ?out|sign ?out|log off)\s*$/i })
    .count()
    .catch(() => 0)) > 0;

/** Records the main frame's navigation responses (status, method, path) from now on. Call stop() when done. */
export function watchNavigations(page) {
  const seen = [];
  const listener = (response) => {
    try {
      const request = response.request();
      if (request.isNavigationRequest() && response.frame() === page.mainFrame()) {
        seen.push({ status: response.status(), method: request.method(), path: pathOf(response.url()) });
      }
    } catch {
      /* ignore */
    }
  };
  page.on('response', listener);
  return { seen, serverError: () => seen.find((n) => n.status >= 500) || null, stop: () => page.off('response', listener) };
}

async function openPage(page, url) {
  try {
    const response = await page.goto(url, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    return { status: response?.status() ?? 0 };
  } catch (error) {
    return { status: 0, error: short(error) };
  }
}

/**
 * Opens the page that shows the sign-in form. The configured Login URL is used when it
 * loads (HTTP below 400) with a password field. Otherwise, if the application URL is a
 * different page that shows a sign-in form, that form is used and a warning explains why
 * (common mistake: a protected page or the form's submission address entered as Login URL).
 * The saved settings are never changed. Returns { ok: true } or a BLOCKED-type failure.
 */
export async function openLoginForm(page, auth, { log, fallbackUrl, actionTimeoutMs = 5000 }) {
  const configured = await openPage(page, auth.loginUrl);
  const hasForm = async () => {
    if (auth.passwordSelector) return (await page.locator(auth.passwordSelector).first().isVisible().catch(() => false)) || false;
    return (await page.locator('input[type=password]:visible').first().waitFor({ state: 'visible', timeout: actionTimeoutMs }).then(() => true).catch(() => false));
  };
  const describe = (r) => (r.error ? `could not be opened (${r.error})` : `returned HTTP ${r.status}`);
  log('info', `Sign in: open the login page ${auth.loginUrl} (${configured.error ? 'not reachable' : `HTTP ${configured.status}`}, before any credentials are entered)`);
  if (!configured.error && configured.status > 0 && configured.status < 400 && (await hasForm())) return { ok: true, formUrl: auth.loginUrl };

  const problem = configured.error || configured.status >= 400 ? describe(configured) : 'shows no sign-in form (no password field)';
  const canFallBack = fallbackUrl && new URL(fallbackUrl).href !== new URL(auth.loginUrl).href && new URL(fallbackUrl).origin === new URL(auth.loginUrl).origin;
  if (canFallBack) {
    const fallback = await openPage(page, fallbackUrl);
    if (!fallback.error && fallback.status > 0 && fallback.status < 400 && (await hasForm())) {
      log(
        'warn',
        `The configured Login URL ${problem} before any credentials were entered, so the sign-in form on the application URL ${fallbackUrl} is used instead. Set the Login URL to the page that shows the sign-in form (not a protected page or the address the form submits to).`
      );
      return { ok: true, formUrl: fallbackUrl };
    }
  }

  const where = `The Login URL ${auth.loginUrl} ${problem} before any credentials were entered`;
  if (configured.error) return { ok: false, kind: 'environment', phase: 'before-submit', message: `${where}: the login page is unreachable.` };
  if (configured.status >= 500) return { ok: false, kind: 'environment', phase: 'before-submit', message: `${where} (server error).` };
  if (configured.status >= 400) {
    return {
      ok: false,
      kind: 'config',
      phase: 'before-submit',
      message: `${where}. Set the Login URL to the page that shows the sign-in form${[400, 405].includes(configured.status) ? '; this address looks like the form\'s submission endpoint' : ''}.`,
    };
  }
  return {
    ok: false,
    kind: 'config',
    phase: 'before-submit',
    message: auth.passwordSelector
      ? `The password field selector "${auth.passwordSelector}" matched no visible element on ${auth.loginUrl}.`
      : `No password field was found on ${auth.loginUrl}. Set the Login URL to the page with the sign-in form, or set the password field selector in the advanced settings.`,
  };
}

/**
 * Opens the login form, fills the configured credentials, submits and verifies the result.
 * @param {import('playwright').Page} page
 * @param {{loginUrl, username, password, usernameSelector, passwordSelector, submitSelector, successCheck, problem?}} auth
 * @param {{ log: (level: string, message: string) => void, actionTimeoutMs: number, verifyTimeoutMs: number, fallbackUrl?: string }} options
 */
export async function signIn(page, auth, { log, actionTimeoutMs, verifyTimeoutMs, fallbackUrl }) {
  if (auth.problem) return { ok: false, kind: 'config', phase: 'before-submit', message: auth.problem };
  if (!auth.username || !auth.password) {
    return { ok: false, kind: 'config', phase: 'before-submit', message: 'Authentication is enabled but the user ID or password is missing. Enter them in Authentication Setup.' };
  }

  const opened = await openLoginForm(page, auth, { log, fallbackUrl, actionTimeoutMs });
  if (!opened.ok) return opened;
  const config = (message) => ({ ok: false, kind: 'config', phase: 'before-submit', message });

  const password = await field(page, auth.passwordSelector, 'password field', actionTimeoutMs, async () => {
    const loc = page.locator('input[type=password]:visible').first();
    return (await loc.count()) ? { loc } : { problem: `No password field was found on ${page.url()}.` };
  });
  if (password.problem) return config(password.problem);

  const user = await field(page, auth.usernameSelector, 'username field', actionTimeoutMs, async () => {
    const loc = await firstVisible(page, USER_FIELDS);
    return loc ? { loc } : { problem: `No user ID / email field was found on ${page.url()}. Set the username field selector in the advanced settings.` };
  });
  if (user.problem) return config(user.problem);

  const captcha = await captchaOnPage(page);
  if (captcha) {
    return { ok: false, kind: 'environment', phase: 'before-submit', message: `The login form requires ${captcha}. TestPilot does not solve CAPTCHAs; use a test environment without one.` };
  }

  let submit = null;
  if (auth.submitSelector) {
    const found = await field(page, auth.submitSelector, 'login button', actionTimeoutMs, null);
    if (found.problem) return config(found.problem);
    submit = found.loc;
  } else {
    const named = page
      .locator('button:visible, input[type=submit]:visible, [role=button]:visible')
      .filter({ hasText: /log ?in|sign ?in|submit|continue|next/i })
      .first();
    // <input type="submit" value="Log In"> has no text content: match its value.
    const namedInput = page.locator('input[type=submit][value*="log" i]:visible, input[type=submit][value*="sign" i]:visible').first();
    submit = (await named.count()) ? named : (await namedInput.count()) ? namedInput : await firstVisible(page, ['button[type=submit]:visible', 'input[type=submit]:visible']);
  }

  const linesBefore = await pageLines(page);
  const formUrl = page.url();
  const navigations = watchNavigations(page);
  try {
    try {
      log('info', 'Sign in: enter the configured user ID (hidden)');
      await user.loc.fill(auth.username);
      log('info', 'Sign in: enter the configured password (hidden)');
      await password.loc.fill(auth.password);
      if (submit) {
        log('info', 'Sign in: click the login button');
        await submit.click();
      } else {
        log('info', 'Sign in: no login button found; press Enter in the password field');
        await password.loc.press('Enter');
      }
    } catch (error) {
      return config(`The login form could not be filled in: ${short(error)}`);
    }

    const serverError = () => {
      const hit = navigations.serverError();
      return hit
        ? {
            ok: false,
            kind: 'environment',
            phase: 'after-submit',
            message: `The server returned HTTP ${hit.status} after the credentials were submitted (${hit.method} ${hit.path}). The website could not process the sign-in; this is a server problem, not a verified rejection of the credentials.`,
          }
        : null;
    };

    // Wait for the result: the success check (if configured) or the login form going away.
    const check = auth.successCheck;
    const started = Date.now();
    let goneStreak = 0;
    while (Date.now() - started < verifyTimeoutMs) {
      await sleep(300);
      const error5xx = serverError();
      if (error5xx) return error5xx;
      if (check && isUrlCheck(check)) {
        if (urlMatches(page.url(), check, auth.loginUrl)) return done(page, log, navigations, `the address is ${pathOf(page.url())}`);
      } else if (check) {
        try {
          if (await page.locator(check).first().isVisible()) return done(page, log, navigations, `"${check}" is visible`);
        } catch (error) {
          if (isSelectorSyntaxError(error)) return { ...config(`The successful login selector "${check}" is not a valid selector.`), phase: 'after-submit' };
        }
      } else {
        goneStreak = (await visiblePasswordFields(page)) === 0 ? goneStreak + 1 : 0;
        if (goneStreak >= 2) return done(page, log, navigations, `the login form is gone (now on ${pathOf(page.url())})`);
      }
      // Early refusal: the form is still there and a new error message appeared.
      if (Date.now() - started > 1500 && (await visiblePasswordFields(page)) > 0) {
        const message = await verifiedErrorMessage(page, linesBefore);
        if (message) return rejected(log, navigations, message);
      }
    }

    const error5xx = serverError();
    if (error5xx) return error5xx;
    logNavigations(log, navigations);
    if ((await visiblePasswordFields(page)) > 0) {
      const message = await verifiedErrorMessage(page, linesBefore);
      if (message) return rejected(log, navigations, message);
      return {
        ok: false,
        kind: 'unconfirmed',
        phase: 'after-submit',
        message: `The credentials were submitted, but the login form is still shown on ${pathOf(page.url())} and no error message or success could be verified within ${Math.round(verifyTimeoutMs / 1000)} s.`,
      };
    }
    return {
      ok: false,
      kind: 'failed',
      phase: 'after-submit',
      message: `The login form was submitted (from ${pathOf(formUrl)}), but the successful login check "${check}" was not met within ${Math.round(verifyTimeoutMs / 1000)} s; now on ${pathOf(page.url())}.`,
    };
  } finally {
    navigations.stop();
  }
}

function logNavigations(log, navigations) {
  if (navigations.seen.length) log('info', `Sign in: after submitting: ${navigations.seen.map((n) => `${n.method} ${n.path} -> HTTP ${n.status}`).join(', ')}`);
}

function rejected(log, navigations, message) {
  logNavigations(log, navigations);
  return { ok: false, kind: 'rejected', phase: 'after-submit', message: `The website rejected the configured credentials with the message "${message.slice(0, 150)}".` };
}

function done(page, log, navigations, how) {
  logNavigations(log, navigations);
  log('info', `Sign in: successful (${how})`);
  return { ok: true, url: page.url() };
}

/** Cookies + localStorage (Playwright storage state) and the origin's sessionStorage, kept in memory only. */
export async function captureSession(context, page, origin) {
  const storageState = await context.storageState();
  let sessionEntries = [];
  try {
    if (new URL(page.url()).origin === origin) sessionEntries = await page.evaluate(() => Object.entries(sessionStorage));
  } catch {
    sessionEntries = [];
  }
  return { storageState, sessionEntries };
}

/** Restores sessionStorage on pages of the target origin in a new context. */
export async function restoreSessionStorage(context, origin, entries) {
  if (!entries?.length) return;
  await context.addInitScript(
    ({ origin: o, entries: list }) => {
      if (location.origin !== o) return;
      for (const [key, value] of list) if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, value);
    },
    { origin, entries }
  );
}

/** After a test: does the page look signed out (login page or a password field)? */
export async function looksSignedOut(page, auth) {
  try {
    const login = new URL(auth.loginUrl);
    const now = new URL(page.url());
    if (now.origin === login.origin && now.pathname === login.pathname && login.pathname !== '/') return true;
  } catch {
    /* fall through */
  }
  return (await visiblePasswordFields(page)) > 0;
}

// ----- which test cases need a signed-in session ("With Authentication" mode) -----

const NEEDS_SIGN_IN = /\b(signed|logged)[- ]in\b|\bconfigured test account\b|\bauthenticated (user|session)\b|\bafter (logging|signing) in\b|\bwith (a |an )?(valid )?session\b/i;
const SIGNED_OUT = /\bnot (signed|logged)[- ]in\b|\bsigned[- ]out\b|\blogged[- ]out\b|\bwithout (logging in|signing in|log ?in|login|authentication)\b|\bunauthenticated\b|\bguest\b|\banonymous\b/i;

/**
 * True when a test case needs the run's signed-in session: its preconditions, test data or
 * title say so (e.g. "User is signed in with the project's configured test account"), and it
 * is not about signed-out behaviour. Public test cases (e.g. Registration, "User is on the
 * login page") run without signing in and do not depend on the sign-in result.
 */
export function needsSignedInSession(testCase) {
  const pre = String(testCase.preconditions || '');
  const data = String(testCase.testData || '');
  const title = String(testCase.title || '');
  if (SIGNED_OUT.test(pre) || SIGNED_OUT.test(title)) return false;
  return NEEDS_SIGN_IN.test(pre) || /\bconfigured test account\b/i.test(data) || NEEDS_SIGN_IN.test(title);
}
