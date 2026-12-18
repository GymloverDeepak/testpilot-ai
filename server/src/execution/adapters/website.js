// Generic, site-independent automation for any public website that has no
// application-specific adapter. AI-generated test cases are never turned into
// code: a test case runs only when it matches one of the reviewed scenarios
// below, which use checks that are meaningful on every website (page load,
// script errors, broken assets, layout overflow, named sections, navigation
// links). Everything they cannot observe is reported as not verifiable, so the
// result is Blocked, never Passed.
//
// Safety: read-only. The scenarios only open pages of the target origin, scroll,
// open menus and follow same-origin links. They never fill or submit forms,
// download files or click other buttons. The runner blocks every other origin.
import { checkApplicationUrlSyntax } from '../../utils/networkSafety.js';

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

const scenarios = [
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
];

const features = [
  { name: 'Page loads with HTTP status below 400 and visible content', supported: true },
  { name: 'No script errors, broken requests or broken images on the site', supported: true },
  { name: 'No horizontal overflow on desktop and phone widths', supported: true },
  { name: 'Named sections (e.g. "Features and Install sections") are present', supported: true },
  { name: 'Navigation through same-origin links and menus', supported: true },
  { name: 'Forms, sign-in, search, calculations and in-app screens (need automation written for the application)', supported: false },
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
  unsupported: [],
  features,
  noMatchReason:
    'Generic website checks cover page loading, layout, named sections and navigation only. This test case needs automation written for this application (for example forms, calculations, search or in-app screens). Test it manually or add a reviewed scenario.',
};
