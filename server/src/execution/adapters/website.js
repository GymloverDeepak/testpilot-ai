// Generic, site-independent automation for any public website that has no
// application-specific adapter. AI-generated test cases are never turned into
// code: a test case runs only when it matches one of the reviewed scenarios
// below, which use checks that are meaningful on every website (page load,
// script errors, broken assets, layout overflow, named sections, navigation
// links). Everything they cannot observe is reported as not verifiable, so the
// result is Blocked, never Passed.
//
// Safety: read-only apart from two harmless inputs. The scenarios open pages of
// the target origin, scroll, open menus and follow same-origin links. The only
// typing: a sign-in form may be submitted once with obviously invalid credentials
// (never when it has a CAPTCHA; CAPTCHAs are never solved), and a value may be
// typed into a number or search field without submitting anything. They never
// download files or click other buttons. The runner blocks every other origin.
import { checkApplicationUrlSyntax } from '../../utils/networkSafety.js';
import { openLoginForm, pageLines, signedInIndicator, successPath, verifiedErrorMessage, watchNavigations } from '../authLogin.js';

const MOBILE = { width: 390, height: 844 };

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normalize = (text) => String(text || '').replace(/\s+/g, ' ').trim();

/** Records same-origin problems while the page loads. Call before navigating. */
function watch(page, origin) {
  const diag = { scriptErrors: [], badResponses: [], failedRequests: [] };
  page.on('pageerror', (err) => diag.scriptErrors.push(normalize(err?.message).slice(0, 200)));
  page.on('response', (res) => {
    try {
      if (new URL(res.url()).origin === origin && res.status() >= 400) diag.badResponses.push(`${res.status()} ${res.url()}`);
    } catch {
      /* ignore unparsable URLs */
    }
  });
  page.on('requestfailed', (req) => {
    try {
      if (new URL(req.url()).origin === origin) diag.failedRequests.push(`${req.failure()?.errorText || 'failed'} ${req.url()}`);
    } catch {
      /* ignore */
    }
  });
  return diag;
}

/** Opens the project's application URL and waits for it to settle. */
async function openSite(page, t) {
  const url = t.targetUrl || `${t.baseUrl}/`;
  t.step(`Open ${url}`);
  const response = await page.goto(url, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => t.note('The page kept loading in the background after 5 s; continuing.'));
  return response;
}

/** Scrolls to the bottom in steps (loads lazy images), then back to the top. */
async function scrollThrough(page, t) {
  t.step('Scroll through the whole page');
  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
}

const horizontalOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Same-origin images that finished loading without any pixels (broken). */
const brokenImages = (page, origin) =>
  page.evaluate(
    (o) =>
      [...document.images]
        .filter((img) => {
          try {
            return new URL(img.currentSrc || img.src, location.href).origin === o && img.complete && img.naturalWidth === 0;
          } catch {
            return false;
          }
        })
        .map((img) => img.currentSrc || img.src),
    origin
  );

/** Section names from phrases like "the Features and Install sections". */
export function sectionNames(text) {
  const names = [];
  const pattern = /\b((?:[A-Z][\w'’&-]*)(?:\s*(?:,|and|&)\s*[A-Z][\w'’&-]*)*)\s+sections?\b/g;
  for (const match of String(text || '').matchAll(pattern)) {
    for (const name of match[1].split(/\s*(?:,|\band\b|&)\s*/)) {
      const clean = name.trim();
      if (clean && !/^(The|All|Each|Both|Main|Page)$/.test(clean) && !names.includes(clean)) names.push(clean);
    }
  }
  return names;
}

/** Target of "Verify navigation to Settings screen" / "Open the About page". */
export function navigationTarget(title) {
  const text = String(title || '');
  const patterns = [
    /navigat\w*\s+to\s+(?:the\s+)?(.+?)(?:\s+(?:screen|page|section|tab|view)\b|$)/i,
    /(?:open|go to|opens?)\s+(?:the\s+)?(.+?)\s+(?:screen|page|section|tab|view)\b/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) {
      const name = match[1].replace(/\b(via|from|using|through)\b.*$/i, '').trim();
      if (name && name.length <= 40) return name;
    }
  }
  return null;
}

/** Source-code identifiers such as "StatCard" in an expectation (not visible UI text). */
const componentNames = (text) => [...new Set(String(text || '').match(/\b[A-Z][a-z]+(?:[A-Z][a-z]+)+\b/g) || [])];

/** Is something with this name on the page (heading, id, landmark label or link text)? */
const hasNamedSection = (page, name) =>
  page.evaluate((n) => {
    const word = new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const id = n.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (document.getElementById(id) || document.getElementById(n.toLowerCase())) return `element #${id}`;
    const heading = [...document.querySelectorAll('h1,h2,h3,h4,[role=heading]')].find((h) => word.test(h.innerText || ''));
    if (heading) return `heading "${heading.innerText.trim().slice(0, 60)}"`;
    const region = [...document.querySelectorAll('section[aria-label],[role=region][aria-label]')].find((s) => word.test(s.getAttribute('aria-label')));
    if (region) return `section "${region.getAttribute('aria-label')}"`;
    return '';
  }, name);

/** Visible links inside the page header or navigation landmarks. */
const navigationLinks = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('header a[href], nav a[href], [role=navigation] a[href]')]
      .filter((a) => {
        const r = a.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(a).visibility !== 'hidden';
      })
      .map((a) => (a.innerText || a.getAttribute('aria-label') || '').replace(/s+/g, ' ').trim().slice(0, 40))
      .filter(Boolean)
  );

/** Visible sign-in form on the current page: { user, password, submit, captcha } locators/text, or null. */
async function findSignInForm(page) {
  const password = page.locator('input[type=password]:visible').first();
  if (!(await password.count())) return null;
  const user = page
    .locator('input[type=email]:visible, input[type=text]:visible, input:not([type]):visible')
    .filter({ hasNot: page.locator('[placeholder*="captcha" i]') })
    .first();
  const submit = page
    .locator('button:visible, input[type=submit]:visible')
    .filter({ hasText: /log ?in|sign ?in|submit|continue/i })
    .first();
  const anySubmit = (await submit.count()) ? submit : page.locator('button[type=submit]:visible, input[type=submit]:visible').first();
  const captcha = await page.evaluate(() => {
    const iframe = [...document.querySelectorAll('iframe')].find((f) => /recaptcha|hcaptcha|turnstile|captcha/i.test(f.src || ''));
    if (iframe) return 'an embedded CAPTCHA widget';
    const el = [...document.querySelectorAll('label, input, p, span, div')].find(
      (n) => n.children.length === 0 && /captcha/i.test(`${n.textContent || ''} ${n.getAttribute?.('placeholder') || ''}`)
    );
    return el ? `"${(el.textContent || el.getAttribute('placeholder') || 'CAPTCHA').trim().slice(0, 60)}"` : '';
  });
  return {
    user: (await user.count()) ? user : null,
    password,
    submit: (await anySubmit.count()) ? anySubmit : null,
    captcha,
  };
}

/** "Username: wrong_user; Password: x" -> { username: 'wrong_user', password: 'x' } */
function credentialsFromData(testData) {
  const pick = (key) => new RegExp(`${key}\\s*[:=]\\s*([^;,\\n]+)`, 'i').exec(testData || '')?.[1]?.trim() || '';
  return { username: pick('(?:user ?name|email|user)'), password: pick('password') };
}

/** Readable feature name: module "WaterTracker" -> "Water Tracker", "BmiScreen" -> "Bmi". */
export function featureName(testCase) {
  const module = String(testCase.module || '').trim();
  if (/^[A-Z][A-Za-z0-9]+$/.test(module)) {
    const words = module.replace(/(Screen|Page|View|Component|Section)$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
    if (words.trim()) return words.trim();
  }
  if (module && !/[-_/]/.test(module)) return module;
  return normalize(String(testCase.title || '').replace(/^verify\s+(that\s+)?/i, '')).slice(0, 60);
}

/** Counts visible inputs and non-navigation buttons on the page. */
const interactiveControls = (page) =>
  page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const inputs = [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(visible).length;
    const buttons = [...document.querySelectorAll('button, [role=button]')].filter((b) => visible(b) && !b.closest('header, nav, [role=navigation]')).length;
    return { inputs, buttons };
  });

// Generic expectations that need application-specific automation.
const NEEDS_APP_AUTOMATION = [
  [/statistic|stat cards?|counters?\b|charts?\b|graphs?\b/i, 'Statistics are shown'],
  [/\b(log ?in|sign ?in|sign ?up|register)\b/i, 'Sign-in / registration works'],
  [/\b(submit|form|input|validation)\b/i, 'Form behaviour is correct'],
];

function healthChecks(scenario) {
  return {
    ...scenario,
    async run(page, t) {
      const origin = t.baseUrl;
      const diag = watch(page, origin);
      const response = await openSite(page, t);
      const status = response?.status() ?? 0;
      t.check('The page loads (HTTP status below 400)', status > 0 && status < 400, `HTTP ${status || 'no response'} for ${page.url()}.`);

      const title = (await page.title()).trim();
      const text = normalize(await page.locator('body').innerText({ timeout: 5000 }).catch(() => ''));
      const h1 = normalize(await page.locator('h1').first().innerText({ timeout: 2000 }).catch(() => ''));
      t.step(`Title: "${title}". Main heading: "${h1.slice(0, 80)}". Visible text: ${text.length} characters.`);
      t.check('The page shows visible content', text.length >= 50, text.length >= 50 ? `${text.length} characters of text; heading "${h1.slice(0, 60) || 'none'}".` : `Only ${text.length} characters of visible text.`);

      await scrollThrough(page, t);

      t.check(
        'No script errors while loading',
        diag.scriptErrors.length === 0,
        diag.scriptErrors.length ? `${diag.scriptErrors.length} error(s): ${diag.scriptErrors.slice(0, 3).join(' | ')}` : 'None.'
      );
      const broken = [...diag.badResponses, ...diag.failedRequests];
      t.check(
        'No broken requests to the site (assets, data)',
        broken.length === 0,
        broken.length ? `${broken.length} broken: ${broken.slice(0, 3).join(' | ')}` : 'All same-origin requests succeeded.'
      );
      const images = await brokenImages(page, origin);
      t.check('No broken images', images.length === 0, images.length ? `${images.length} broken: ${images.slice(0, 3).join(' | ')}` : 'All images loaded.');

      const desktop = await horizontalOverflow(page);
      t.check('No horizontal overflow at desktop width (1280 px)', desktop <= 1, desktop <= 1 ? 'Content fits the window.' : `Content is ${desktop} px wider than the window.`);
      if (t.expects(/responsive|mobile|layout|overlap|screen sizes?|small screen/i)) {
        t.step(`Resize to a phone-sized viewport (${MOBILE.width} x ${MOBILE.height})`);
        await page.setViewportSize(MOBILE);
        await page.waitForTimeout(500);
        const mobile = await horizontalOverflow(page);
        t.check('No horizontal overflow at phone width (390 px)', mobile <= 1, mobile <= 1 ? 'Content fits the window.' : `Content is ${mobile} px wider than the window.`);
        await page.setViewportSize({ width: 1280, height: 800 });
      }

      const all = `${t.testCase.title}\n${(t.testCase.testSteps || []).join('\n')}\n${t.expected}`;
      for (const name of sectionNames(all)) {
        const found = await hasNamedSection(page, name);
        t.check(`The "${name}" section is present`, Boolean(found), found ? `Found ${found}.` : `No heading, id or labelled section named "${name}".`);
      }

      if (t.expects(/navigation|nav links?|menu/i)) {
        const links = await navigationLinks(page);
        t.check('Navigation links are visible', links.length > 0, links.length ? `${links.length} link(s): ${links.slice(0, 6).join(', ')}.` : 'No visible links in the header or navigation.');
      }

      for (const component of componentNames(t.expected)) {
        t.unverifiable(`"${component}" is shown`, `"${component}" is a source-code component name; generic website checks cannot identify it on the rendered page.`);
      }
      for (const [pattern, label] of NEEDS_APP_AUTOMATION) {
        if (pattern.test(t.expected)) t.unverifiable(label, 'Needs automation written for this application; generic website checks do not cover it.');
      }
    },
  };
}

const SIGN_IN = /\b(log ?in|sign ?in)\b/i;
const BAD_CREDENTIALS = /\b(invalid|wrong|incorrect|bad)\b/i;

/** Opens the site and returns the sign-in form, following a same-origin "Log in" link if needed. */
async function openSignIn(page, t) {
  if (t.auth?.loginUrl) {
    // "With Authentication": the configured login page (its HTTP status is checked; a page that
    // fails to load falls back to the form on the application URL, see openLoginForm).
    const opened = await openLoginForm(page, t.auth, { log: (level, message) => (level === 'warn' ? t.warn(message) : t.step(message)), fallbackUrl: t.targetUrl });
    if (!opened.ok) {
      t.signInProblem = opened.message;
      return null;
    }
    return findSignInForm(page);
  }
  await openSite(page, t);
  let form = await findSignInForm(page);
  if (!form) {
    const link = page.locator('a[href]:visible, button:visible').filter({ hasText: /^\s*(log ?in|sign ?in)\s*$/i }).first();
    if (await link.count()) {
      t.step('Open the sign-in page through the "Log in" link');
      await link.click();
      await page.waitForLoadState('load', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(800);
      if (new URL(page.url()).origin === t.baseUrl) form = await findSignInForm(page);
    }
  }
  return form;
}

/**
 * "With Authentication" only: wrong-password test on the configured login form. The result rests
 * on assertions that were actually made:
 *  - PASSED: access was denied AND a new error message was verified on the page;
 *  - FAILED: the invalid credentials were accepted (signed-in page with a log-out control);
 *  - BLOCKED: login page or server error (HTTP 5xx before/after submitting), CAPTCHA, no form, or
 *    access denied but no error message could be identified (a missing message alone never FAILS).
 * A user ID that does not exist is used, so the real test account cannot be locked out.
 */
async function invalidSignInWithConfiguredLogin(page, t) {
  const label = 'Invalid credentials are refused';
  const form = await openSignIn(page, t);
  if (!form) {
    t.unverifiable(label, t.signInProblem || `No sign-in form on ${page.url()}.`);
    return;
  }
  if (form.captcha) {
    t.unverifiable(label, `The sign-in form requires a CAPTCHA (${form.captcha}). TestPilot does not solve CAPTCHAs, so no sign-in attempt was submitted.`);
    return;
  }
  const userField = t.auth.usernameSelector ? page.locator(t.auth.usernameSelector).first() : form.user;
  const passwordField = t.auth.passwordSelector ? page.locator(t.auth.passwordSelector).first() : form.password;
  const submit = t.auth.submitSelector ? page.locator(t.auth.submitSelector).first() : form.submit;
  if (!userField || !(await userField.count()) || !(await passwordField.count())) {
    t.unverifiable(label, 'The sign-in form has no recognisable user ID field; set the username field selector in Authentication Setup.');
    return;
  }
  const data = credentialsFromData(t.testData);
  const usable = (value) => value && !/configured|test account/i.test(value);
  const isEmail = (await userField.getAttribute('type')) === 'email';
  const username = isEmail ? 'testpilot.invalid@example.invalid' : 'testpilot_invalid_user';
  const password = usable(data.password) ? data.password : 'testpilot-invalid-password';
  t.note('A user ID that does not exist is used with a wrong password, so the real test account cannot be locked out.');
  const linesBefore = await pageLines(page);
  const navigations = watchNavigations(page);
  t.step(`Enter invalid credentials (user "${username}") and submit once`);
  try {
    await userField.fill(username);
    await passwordField.fill(password);
    if (submit && (await submit.count())) await submit.click();
    else await passwordField.press('Enter');
    await page.waitForLoadState('load', { timeout: 10000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(1000);
  } finally {
    navigations.stop();
  }
  if (navigations.seen.length) t.step(`After submitting: ${navigations.seen.map((n) => `${n.method} ${n.path} -> HTTP ${n.status}`).join(', ')}`);
  const serverError = navigations.serverError();
  if (serverError) {
    t.unverifiable(label, `The server returned HTTP ${serverError.status} after submitting (${serverError.method} ${serverError.path}); the response is a server error, not a verified rejection.`);
    return;
  }
  const still = await findSignInForm(page);
  const signedIn = !still && (await signedInIndicator(page));
  const message = await verifiedErrorMessage(page, linesBefore);
  if (signedIn) {
    t.check('Access is denied', false, `Signed in with invalid credentials: ${page.url()} shows a log-out control.`);
  } else if (still) {
    t.check('Access is denied (the sign-in form is still shown)', true, `Still on the sign-in form (${page.url()}).`);
  } else {
    t.unverifiable('Access is denied', `The sign-in form disappeared but no signed-in page was detected (now on ${page.url()}).`);
  }
  if (message) t.check('An error message is shown', true, `Message: "${message.slice(0, 120)}".`);
  else if (!signedIn) t.unverifiable('An error message is shown', 'No new error message could be identified on the page after submitting; check the message manually.');
}

const box = async (locator) => (locator ? locator.boundingBox() : null);
const overlaps = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// Scenarios available only in "With Authentication" mode (requiresAuth). They never see the
// credentials: t.signIn() types them, and every message is redacted by the runner.
const SIGNED_OUT_WORDS = /\b(without (log ?in|login|authentication|signing in)|unauthenticated|unauthori[sz]ed|guests?|signed[- ]out|logged[- ]out|not (logged|signed) in|anonymous)\b/i;
const VALID_SIGN_IN = /\bvalid credentials|\bsuccessful(ly)? (log ?in|sign ?in)|\b(log ?in|sign ?in) successfully|\b(log ?in|sign ?in) with (the )?(configured|correct|registered|test) (account|user|credentials)/i;

/** Same-origin paths named in a test case's data or steps, e.g. "/dashboard". */
function namedPaths(t) {
  const text = `${t.testData}\n${(t.testCase.testSteps || []).join('\n')}`;
  return [...new Set([...text.matchAll(/(?:^|[\s"'(])(\/[a-z0-9][\w\-/]*)/gi)].map((m) => m[1]))].slice(0, 3);
}

const authenticatedScenarios = [
  {
    id: 'website-valid-sign-in',
    title: 'Sign-in with the configured account succeeds',
    verifies: 'Opens the configured login page, enters the configured user ID and password (never logged), submits and verifies the successful login check (or that the login form is gone).',
    requiresAuth: true,
    session: 'own',
    matches: (tc) => VALID_SIGN_IN.test(tc.title || '') && !BAD_CREDENTIALS.test(tc.title || ''),
    async run(page, t) {
      const result = await t.signIn(page);
      const label = 'Sign-in with the configured account succeeds';
      if (result.ok) t.check(label, true, `Signed in; now on ${page.url()}.`);
      else if (result.kind === 'rejected' || result.kind === 'failed') t.check(label, false, result.message);
      else t.unverifiable(label, result.message);
      if (result.ok && t.expects(/log ?out|sign ?out/i)) {
        t.note('The expected result mentions signing out; that part is not exercised (it could end the shared session).');
      }
    },
  },
  {
    id: 'website-signed-in-page',
    title: 'Signed-in user can open a protected page',
    verifies: 'With the run\'s signed-in session (no new sign-in), opens the protected address (from the test case, else the successful login URL, else the application URL) and checks that it loads, shows content and does not show the login form.',
    requiresAuth: true,
    matches: (tc) =>
      /\b(protected|private|restricted|authenticated|dashboard|members?|my account|after (log ?in|login|sign ?in|signing in)|signed[- ]in|logged[- ]in)\b/i.test(`${tc.title} ${tc.module || ''}`) &&
      !SIGNED_OUT_WORDS.test(tc.title || '') &&
      !BAD_CREDENTIALS.test(tc.title || ''),
    async run(page, t) {
      const explicit = namedPaths(t);
      const target = explicit[0] ? new URL(explicit[0], t.baseUrl).href : successPath(t.auth) ? new URL(successPath(t.auth), t.baseUrl).href : t.targetUrl;
      t.step(`Open ${target} with the signed-in session`);
      const response = await page.goto(target, { waitUntil: 'load' });
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      const status = response?.status() ?? 0;
      t.check('The protected page loads (HTTP status below 400)', status > 0 && status < 400, `HTTP ${status || 'no response'} for ${page.url()}.`);
      const form = await findSignInForm(page);
      t.check('The signed-in user is not sent to the login form', !form, form ? `The login form is shown on ${page.url()}: the session was not accepted.` : `No login form; on ${page.url()}.`);
      const text = normalize(await page.locator('body').innerText({ timeout: 5000 }).catch(() => ''));
      t.check('The page shows content', text.length >= 20, `${text.length} characters of visible text.`);
    },
  },
];

const scenarios = [
  ...authenticatedScenarios,
  {
    id: 'website-sign-in-form',
    title: 'Sign-in form is shown',
    session: 'guest',
    verifies: 'The sign-in page shows a username/email field, a password field and a sign-in button, laid out without overlapping and inside the window.',
    matches: (tc) => SIGN_IN.test(tc.title || '') && /\b(render|renders|display|displays|visible|fields?|shown|appear)/i.test(tc.title || '') && !BAD_CREDENTIALS.test(tc.title || '') && !/valid credentials|success/i.test(tc.title || ''),
    async run(page, t) {
      const form = await openSignIn(page, t);
      if (!form) {
        t.unverifiable('A sign-in form is shown', t.signInProblem || `No password field on ${page.url()} or behind a "Log in" link; this website has no sign-in form to check.`);
        return;
      }
      const userText = form.user ? `${(await form.user.getAttribute('type')) || 'text'} field "${(await form.user.getAttribute('placeholder')) || (await form.user.getAttribute('name')) || ''}"` : '';
      t.check('A username or email field is visible', Boolean(form.user), form.user ? `Found ${userText}.` : 'No visible text or email field next to the password field.');
      t.check('A password field is visible', true, `Found password field "${(await form.password.getAttribute('placeholder')) || ''}".`);
      const label = form.submit ? normalize((await form.submit.innerText().catch(() => '')) || (await form.submit.getAttribute('value')) || '') : '';
      t.check('A sign-in button is visible', Boolean(form.submit), form.submit ? `Button "${label}".` : 'No visible sign-in or submit button.');
      if (t.expects(/align|layout|overlap|position/i)) {
        const boxes = { user: await box(form.user), password: await box(form.password), button: await box(form.submit) };
        const parts = Object.entries(boxes).filter(([, b]) => b);
        const clash = parts.flatMap(([a, ba], i) => parts.slice(i + 1).filter(([, bb]) => overlaps(ba, bb)).map(([b]) => `${a}/${b}`));
        const width = await page.evaluate(() => window.innerWidth);
        const outside = parts.filter(([, b]) => b.x < 0 || b.x + b.width > width + 1).map(([n]) => n);
        const fields = [boxes.user, boxes.password].filter(Boolean);
        const lined = fields.length < 2 || Math.abs(fields[0].x - fields[1].x) <= 4 || Math.abs(fields[0].x + fields[0].width / 2 - (fields[1].x + fields[1].width / 2)) <= 4;
        t.check(
          'The fields and button are aligned (no overlap, inside the window, fields lined up)',
          !clash.length && !outside.length && lined,
          clash.length ? `Overlapping: ${clash.join(', ')}.` : outside.length ? `Outside the window: ${outside.join(', ')}.` : lined ? 'No overlap; the fields share the same left edge or centre.' : `The fields are not lined up (left edges ${Math.round(fields[0].x)} px and ${Math.round(fields[1].x)} px).`
        );
      }
    },
  },
  {
    id: 'website-invalid-sign-in',
    title: 'Sign-in with invalid credentials is refused',
    session: 'guest',
    verifies: 'Submitting the sign-in form once with obviously invalid credentials keeps the user on the sign-in form and shows an error message. Never attempted when the form has a CAPTCHA.',
    matches: (tc) => SIGN_IN.test(`${tc.title} ${tc.module || ''}`) && BAD_CREDENTIALS.test(tc.title || ''),
    async run(page, t) {
      if (t.auth) return invalidSignInWithConfiguredLogin(page, t);
      const form = await openSignIn(page, t);
      if (!form) {
        t.unverifiable('Invalid credentials are refused', `No sign-in form on ${page.url()}; this website has no sign-in to test.`);
        return;
      }
      if (form.captcha) {
        t.unverifiable(
          'Invalid credentials are refused with an error message',
          `The sign-in form requires a CAPTCHA (${form.captcha}). TestPilot does not solve CAPTCHAs, so no sign-in attempt was submitted.`
        );
        return;
      }
      if (!form.user || !form.submit) {
        t.unverifiable('Invalid credentials are refused', 'The sign-in form has no recognisable username field or sign-in button.');
        return;
      }
      const data = credentialsFromData(t.testData);
      const isEmail = (await form.user.getAttribute('type')) === 'email';
      const username = isEmail ? 'testpilot.invalid@example.invalid' : data.username || 'testpilot_invalid_user';
      const password = data.password || 'testpilot-invalid-password';
      const urlBefore = page.url();
      const textBefore = normalize(await page.locator('body').innerText().catch(() => ''));
      t.step(`Enter invalid credentials (user "${username}") and submit once`);
      await form.user.fill(username);
      await form.password.fill(password);
      await form.submit.click();
      await page.waitForTimeout(3000);
      const still = await findSignInForm(page);
      t.check('Access is denied (the sign-in form is still shown)', Boolean(still), still ? `Still on the sign-in form (${page.url()}).` : `The sign-in form disappeared; now on ${page.url()} (was ${urlBefore}).`);
      const message = await page.evaluate((before) => {
        const alert = [...document.querySelectorAll('[role=alert], [aria-live]')].map((n) => n.innerText.trim()).find(Boolean);
        if (alert) return alert;
        const lines = document.body.innerText.split('\n').map((l) => l.trim()).filter(Boolean);
        return lines.find((l) => !before.includes(l) && /invalid|incorrect|wrong|failed|error|not (found|match|valid)|try again|denied/i.test(l)) || '';
      }, textBefore);
      t.check('An error message is shown', Boolean(message), message ? `Message: "${message.slice(0, 120)}".` : 'No error message appeared within 3 s.');
    },
  },
  {
    id: 'website-protected-route',
    title: 'Protected page requires sign-in',
    session: 'guest',
    verifies: 'Opening a protected address in a fresh, signed-out browser leads to the sign-in form instead of the protected content.',
    matches: (tc) => /\b(private|protected|restricted|unauthenticated|unauthori[sz]ed|without (log ?in|login|authentication|signing in))\b/i.test(`${tc.title} ${tc.module || ''}`) || /privateroute/i.test(tc.module || ''),
    async run(page, t) {
      const text = `${t.testData}\n${(t.testCase.testSteps || []).join('\n')}`;
      const explicit = [...text.matchAll(/(?:^|[\s"'(])(\/[a-z0-9][\w\-/]*)/gi)].map((m) => m[1]);
      const configured = !explicit.length && t.auth ? successPath(t.auth) : null;
      const paths = explicit.length ? [...new Set(explicit)].slice(0, 3) : [configured || '/'];
      if (configured) t.note(`The test case names no protected address; the configured successful login page ${configured} is used.`);
      else if (!explicit.length) t.note('The test case names no protected address; the site root is used.');
      for (const path of paths) {
        const url = new URL(path, t.baseUrl).href;
        t.step(`Open ${url} without signing in (fresh browser context)`);
        await page.goto(url, { waitUntil: 'load' });
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(500);
        const form = await findSignInForm(page);
        const shown = normalize(await page.locator('body').innerText().catch(() => ''));
        if (form) {
          t.check(`${path} leads to the sign-in page`, true, `Redirected to ${page.url()}; the sign-in form is shown.`);
        } else if (!explicit.length && shown.length >= 50) {
          t.unverifiable(`${path} requires sign-in`, `The site root (${page.url()}) is public and the test case names no protected address to try.`);
        } else if (shown.length >= 50) {
          t.check(`${path} leads to the sign-in page`, false, `The page was shown without signing in (${page.url()}, ${shown.length} characters of content).`);
        } else {
          t.unverifiable(`${path} requires sign-in`, `${page.url()} shows an empty page and no sign-in form; it cannot be told whether this address exists.`);
        }
      }
    },
  },
  {
    id: 'website-number-validation',
    title: 'Number field rejects a negative value',
    verifies: 'A number field on the page refuses a negative value or shows a validation message (the value is typed, nothing is submitted).',
    matches: (tc) => /\bnumber|numeric/i.test(`${tc.title} ${tc.module || ''}`) && /negative/i.test(`${tc.title} ${tc.expectedResult || ''} ${tc.testData || ''}`),
    async run(page, t) {
      await openSite(page, t);
      await scrollThrough(page, t);
      const fields = page.locator('input[type=number]:visible').filter({ hasNot: page.locator('[placeholder*="captcha" i]') });
      const count = await fields.count();
      const real = [];
      for (let i = 0; i < count; i += 1) {
        const f = fields.nth(i);
        if (!/captcha/i.test(`${await f.getAttribute('placeholder')} ${await f.getAttribute('aria-label')} ${await f.getAttribute('name')}`)) real.push(f);
      }
      if (!real.length) {
        t.unverifiable('A negative number is rejected', `The website (${page.url()}) has no number input fields, so there is nothing to validate. The number fields may exist only in the app.`);
        return;
      }
      const value = /-?\d+(?:\.\d+)?/.exec(t.testData)?.[0] || '-50';
      const field = real[0];
      t.step(`Type ${value} into the first number field and leave it (nothing is submitted)`);
      await field.fill(value);
      await field.blur();
      await page.waitForTimeout(500);
      const state = await field.evaluate((el) => ({ value: el.value, valid: el.validity.valid, invalid: el.getAttribute('aria-invalid'), msg: el.validationMessage }));
      const message = normalize(await page.locator('[role=alert]:visible, [aria-live]:visible').first().innerText({ timeout: 500 }).catch(() => ''));
      const rejected = state.value !== value || !state.valid || state.invalid === 'true' || /negative|must be|at least|minimum|greater|invalid/i.test(message);
      t.check(
        `The value ${value} is rejected or a validation message is shown`,
        rejected,
        rejected ? `Value now "${state.value}"; valid: ${state.valid}${state.msg ? `; browser message "${state.msg}"` : ''}${message ? `; message "${message.slice(0, 80)}"` : ''}.` : `The field accepted ${value} without any message.`
      );
    },
  },
  {
    id: 'website-search',
    title: 'Search field is available',
    verifies: 'Looks for a search field on the page; checking filtered results needs automation written for the application, so the result is at best Blocked with what was found.',
    matches: (tc) => /\bsearch/i.test(tc.title || ''),
    async run(page, t) {
      await openSite(page, t);
      const field = page.locator('input[type=search]:visible, input[placeholder*="search" i]:visible, input[aria-label*="search" i]:visible, input[name*="search" i]:visible').first();
      if (!(await field.count())) {
        t.unverifiable('Search filters the list', `The website (${page.url()}) has no search field. The search may exist only in the app.`);
        return;
      }
      const term = /search term\s*[:=]\s*([^;\n]+)/i.exec(t.testData)?.[1]?.trim() || '';
      if (term) {
        t.step(`Type "${term}" into the search field (nothing is submitted)`);
        await field.fill(term);
        await page.waitForTimeout(1000);
      }
      t.unverifiable('Search filters the list', 'A search field exists, but checking that the results are filtered correctly needs automation written for this application.');
    },
  },
  healthChecks({
    id: 'website-health',
    title: 'Page loads and renders correctly',
    verifies:
      'The site loads with HTTP status below 400 and visible content, without script errors, broken requests or broken images, and without horizontal overflow; named sections and navigation links are present when the test case mentions them.',
    matches: (tc) => {
      const title = String(tc.title || '').toLowerCase();
      return (
        (/\b(landing|home|homepage|website|web ?site|web page|main page|site)\b/.test(title) &&
          /\b(load|loads|loading|render|renders|rendering|display|displays|shown|visible|layout|appear|appears)\b/.test(title)) ||
        /\b(responsive|broken (?:links?|images?|assets?)|page load)\b/.test(title)
      );
    },
  }),
  {
    id: 'website-navigation',
    title: 'Navigation to a named page or section',
    verifies: 'A same-origin link (or menu entry) with the given name exists and opens the matching page or section.',
    matches: (tc) => Boolean(navigationTarget(tc.title)),
    async run(page, t) {
      const name = navigationTarget(t.testCase.title);
      const origin = t.baseUrl;
      await openSite(page, t);
      const startUrl = page.url();
      const nameRe = new RegExp(`\\b${escapeRegex(name)}\\b`, 'i');

      const findLink = async () => {
        const links = page.locator('a[href], [role=tab]').filter({ hasText: nameRe });
        const count = await links.count();
        for (let i = 0; i < count; i += 1) {
          const link = links.nth(i);
          if (await link.isVisible()) return link;
        }
        const labelled = page.locator(`a[href][aria-label], [role=tab][aria-label]`);
        const n = await labelled.count();
        for (let i = 0; i < n; i += 1) {
          const link = labelled.nth(i);
          if (nameRe.test((await link.getAttribute('aria-label')) || '') && (await link.isVisible())) return link;
        }
        return null;
      };

      t.step(`Look for a link named "${name}"`);
      let link = await findLink();
      if (!link) {
        const toggle = page.locator('button[aria-expanded], button[aria-label*="menu" i], button:has-text("Menu")').first();
        if ((await toggle.count()) && (await toggle.isVisible())) {
          t.step('Open the navigation menu');
          await toggle.click();
          await page.waitForTimeout(500);
          link = await findLink();
        }
      }
      if (!link) {
        t.unverifiable(
          `Navigate to "${name}"`,
          `No visible link named "${name}" on ${startUrl}. The ${name} screen may exist only in the app, not on this website.`
        );
        return;
      }

      const href = (await link.getAttribute('href')) || '';
      let target = null;
      try {
        target = href ? new URL(href, startUrl) : null;
      } catch {
        target = null;
      }
      if (target && target.origin !== origin) {
        t.unverifiable(`Navigate to "${name}"`, `The "${name}" link leads to another site (${target.origin}); only ${origin} is tested.`);
        return;
      }

      t.step(`Select the "${name}" link${href ? ` (${href})` : ''}`);
      await link.click();
      await page.waitForLoadState('load', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(800);
      const now = page.url();
      const reached = await page.evaluate((n) => {
        const word = new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        const inView = (el) => {
          const r = el.getBoundingClientRect();
          return r.bottom > 0 && r.top < window.innerHeight && r.width > 0;
        };
        const hash = decodeURIComponent(location.hash.slice(1));
        if (hash) {
          const el = document.getElementById(hash);
          if (el && inView(el)) return `section #${hash} is in view`;
        }
        const heading = [...document.querySelectorAll('h1,h2,h3,[role=heading]')].find((h) => word.test(h.innerText || '') && inView(h));
        return heading ? `heading "${heading.innerText.trim().slice(0, 60)}" is in view` : '';
      }, name);
      const changed = now !== startUrl;
      t.check(
        `The "${name}" page or section opens`,
        Boolean(reached) || (changed && new URL(now).origin === origin && !/#$/.test(now)),
        reached ? `${reached} (URL ${now}).` : changed ? `URL changed to ${now}.` : `Nothing changed; still on ${now}.`
      );
    },
  },
  {
    // Last resort: no scenario can check the expected behaviour, so instead of blocking
    // without looking, open the site and report what is actually there. Never passes.
    id: 'website-feature-presence',
    title: 'Feature is present on the website',
    verifies: 'Opens the site and reports whether the feature is reachable (shown, behind sign-in, or missing). Checking its behaviour needs automation written for the application, so the result is Blocked with what was observed.',
    matches: () => true,
    async run(page, t) {
      const name = featureName(t.testCase);
      await openSite(page, t);
      await scrollThrough(page, t);
      const words = name.split(/\s+/).filter((w) => w.length > 1);
      const pattern = new RegExp(words.map(escapeRegex).join('[\\s-]*'), 'i');
      const text = await page.locator('body').innerText().catch(() => '');
      const line = text.split('\n').map((l) => l.trim()).find((l) => pattern.test(l)) || '';
      const signIn = await findSignInForm(page);
      const controls = await interactiveControls(page);
      t.step(`Looked for "${name}": ${line ? `found "${line.slice(0, 80)}"` : 'not mentioned'}; ${controls.inputs} input field(s), ${controls.buttons} button(s); sign-in form: ${signIn ? 'yes' : 'no'}.`);
      const label = `"${normalize(t.expected).slice(0, 120) || t.testCase.title}"`;
      if (signIn && !line && t.auth?.signedIn) {
        t.unverifiable(label, `${page.url()} still shows a sign-in form after signing in with the configured account, and "${name}" is not on it.`);
      } else if (signIn && !line) {
        t.unverifiable(
          label,
          `Not reachable without signing in: ${page.url()} shows a sign-in form${signIn.captcha ? ` with a CAPTCHA (${signIn.captcha})` : ''} and "${name}" is not on it. TestPilot stores no credentials for tested sites and does not bypass sign-in.`
        );
      } else if (!line) {
        t.unverifiable(label, `The website (${page.url()}) does not show "${name}" anywhere (no text, heading or link mentions it). It may exist only in the app, not on this website.`);
      } else if (!controls.inputs) {
        t.unverifiable(
          label,
          `The website only describes it ("${line.slice(0, 80)}") and has no input fields to use it${controls.buttons ? ` (only ${controls.buttons} other button(s))` : ' or buttons'}. The working feature is not part of this website.`
        );
      } else {
        t.unverifiable(label, `"${name}" appears on the website ("${line.slice(0, 80)}") with ${controls.inputs} input field(s), but checking this behaviour needs automation written for this application.`);
      }
    },
  },
];

const unsupported = [
  {
    pattern: /\bvalid credentials|\bsuccessful(ly)? (log ?in|sign ?in)|\b(log ?in|sign ?in) successfully/,
    module: false,
    // "With Authentication": the configured account is used (scenario website-valid-sign-in).
    unlessAuthenticated: true,
    reason: 'a successful sign-in needs a real account; TestPilot stores no passwords for tested sites, so it cannot sign in.',
  },
  {
    pattern: /error ?boundary|simulated (runtime )?error|runtime errors? gracefully/,
    reason: 'a runtime error can only be caused by changing the application code; it cannot be triggered from a browser test of the deployed site.',
  },
];

const features = [
  { name: 'Page loads with HTTP status below 400 and visible content', supported: true },
  { name: 'No script errors, broken requests or broken images on the site', supported: true },
  { name: 'No horizontal overflow on desktop and phone widths', supported: true },
  { name: 'Named sections (e.g. "Features and Install sections") are present', supported: true },
  { name: 'Navigation through same-origin links and menus', supported: true },
  { name: 'Sign-in form is shown; invalid credentials refused (no CAPTCHA forms); protected pages lead to sign-in', supported: true },
  { name: 'Number fields reject negative values (typed, never submitted)', supported: true },
  { name: 'Other features: reports whether they are on the website, behind sign-in or missing (Blocked with the observation)', supported: true },
  { name: 'Successful sign-in, form submission, calculations and search results (need credentials or automation written for the application)', supported: false },
];

export default {
  id: 'website',
  name: 'Generic website checks',
  description:
    'No application-specific automation exists for this site, so generic, read-only browser checks are used: page load, script errors, broken assets, layout, named sections and navigation. Test cases they cannot verify are Blocked with the reason.',
  browser: 'chromium',
  /** Any public http(s) URL; checked again (including DNS) before a run starts. */
  publicWebTarget: true,
  matchesUrl(url) {
    return !checkApplicationUrlSyntax(url).problem;
  },
  origin: (url) => new URL(url).origin,
  scenarios,
  unsupported,
  features,
  noMatchReason:
    'Generic website checks cover page loading, layout, named sections and navigation only. This test case needs automation written for this application (for example forms, calculations, search or in-app screens). Test it manually or add a reviewed scenario.',
};
