/*
 * DEMO DATA: sample content for building the UI only.
 *
 * Nothing in this file comes from a real repository, AI model or test run.
 * Every page that shows it labels it as demo data. In later phases these exports
 * will be replaced by API responses with the same shapes, so components do not
 * need to change.
 *
 * Values are generated with a seeded random generator, so they are the same on
 * every load, and dates are placed relative to today so the dashboard always
 * has recent activity.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const NOW = Date.now();

// Small deterministic pseudo-random generator (mulberry32).
function createRandom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = createRandom(20261217);
const randomInt = (min, max) => Math.floor(random() * (max - min + 1)) + min;

/* ----------------------------- Projects ----------------------------- */

// `runChance` is the share of days with a test run; `failRate` the typical failure share.
const projectSeeds = [
  {
    id: 'proj-storefront',
    name: 'Sample Project: Storefront',
    repository: 'https://github.com/example/storefront-web',
    appUrl: 'https://storefront.example.com',
    description: 'Demo e-commerce site: product catalogue, cart and checkout flows.',
    createdDaysAgo: 120,
    testCount: 48,
    runChance: 0.55,
    failRate: 0.06,
  },
  {
    id: 'proj-banking',
    name: 'Sample Project: Banking Portal',
    repository: 'https://github.com/example/banking-portal',
    appUrl: 'https://bank.example.com',
    description: 'Demo online banking portal: login, account overview and transfers.',
    createdDaysAgo: 110,
    testCount: 62,
    runChance: 0.45,
    failRate: 0.1,
  },
  {
    id: 'proj-helpdesk',
    name: 'Sample Project: Help Desk',
    repository: 'https://github.com/example/helpdesk-app',
    appUrl: 'https://support.example.com',
    description: 'Demo support ticketing app: ticket creation, search and replies.',
    createdDaysAgo: 95,
    testCount: 34,
    runChance: 0.4,
    failRate: 0.04,
  },
  {
    id: 'proj-booking',
    name: 'Sample Project: Travel Booking',
    repository: 'https://github.com/example/travel-booking',
    appUrl: 'https://travel.example.com',
    description: 'Demo booking site: flight search, seat selection and payments.',
    createdDaysAgo: 60,
    testCount: 40,
    runChance: 0.35,
    failRate: 0.14,
  },
  {
    id: 'proj-hr',
    name: 'Sample Project: HR Dashboard',
    repository: 'https://github.com/example/hr-dashboard',
    appUrl: 'https://hr.example.com',
    description: 'Demo internal HR dashboard: employee directory and leave requests.',
    createdDaysAgo: 4,
    testCount: 0,
    runChance: 0,
    failRate: 0,
  },
  {
    id: 'proj-legacy',
    name: 'Sample Project: Legacy CRM',
    repository: 'https://github.com/example/legacy-crm',
    appUrl: 'https://crm.example.com',
    description: 'Demo CRM that is no longer actively tested.',
    createdDaysAgo: 200,
    testCount: 28,
    runChance: 0,
    failRate: 0.08,
    archived: true,
    archivedRuns: 2, // only a couple of old runs, before the 90-day window
  },
];

/* ----------------------------- Test runs ---------------------------- */

const generatedRuns = [];

for (const project of projectSeeds) {
  // Old runs for the archived project, outside the dashboard's 90-day range.
  for (let i = 0; i < (project.archivedRuns || 0); i++) {
    generatedRuns.push({ project, startedAt: NOW - (120 + i * 7) * DAY_MS });
  }
  // Recent runs, at most one per day, over the last 90 days.
  const firstDay = Math.min(89, project.createdDaysAgo);
  for (let daysAgo = firstDay; daysAgo >= 0; daysAgo--) {
    if (random() >= project.runChance) continue;
    const startedAt = NOW - daysAgo * DAY_MS - randomInt(1, 20) * HOUR_MS;
    if (startedAt < NOW) generatedRuns.push({ project, startedAt });
  }
}

generatedRuns.sort((a, b) => a.startedAt - b.startedAt);

export const demoTestRuns = generatedRuns
  .map(({ project, startedAt }, index) => {
    // Some runs are clean; others fail a few tests around the project's fail rate.
    const failed =
      random() < 0.4 ? 0 : Math.max(1, Math.round(project.testCount * project.failRate * random() * 2));
    const total = project.testCount;
    return {
      id: `RUN-${1001 + index}`,
      projectId: project.id,
      projectName: project.name,
      startedAt,
      durationSeconds: randomInt(Math.round(total * 2.5), total * 9),
      total,
      passed: total - failed,
      failed,
      status: failed === 0 ? 'pass' : 'fail',
      browser: ['Chromium', 'Firefox', 'WebKit'][randomInt(0, 2)],
    };
  })
  .reverse(); // newest first

/* ------------------- Projects (with derived fields) ------------------ */

export const demoProjects = projectSeeds.map((seed) => {
  const runs = demoTestRuns.filter((run) => run.projectId === seed.id);
  const lastRun = runs[0] || null;
  const createdAt = NOW - seed.createdDaysAgo * DAY_MS;

  let status = 'not-run';
  if (seed.archived) status = 'archived';
  else if (lastRun) status = lastRun.failed > 0 ? 'attention' : 'healthy';

  return {
    id: seed.id,
    name: seed.name,
    repository: seed.repository,
    appUrl: seed.appUrl,
    description: seed.description,
    createdAt,
    status,
    testCount: seed.testCount,
    runCount: runs.length,
    lastRun,
    lastActivityAt: lastRun ? lastRun.startedAt : createdAt,
  };
});

/* ------------------------------ Reports ------------------------------ */

// Reports are summaries of the two latest runs of each project. No files exist.
export const demoReports = demoProjects
  .flatMap((project) => demoTestRuns.filter((run) => run.projectId === project.id).slice(0, 2))
  .sort((a, b) => b.startedAt - a.startedAt)
  .map((run) => ({
    id: `RPT-${run.id.slice(4)}`,
    runId: run.id,
    projectId: run.projectId,
    projectName: run.projectName,
    executedAt: run.startedAt,
    total: run.total,
    passed: run.passed,
    failed: run.failed,
    passRate: run.total ? run.passed / run.total : 0,
  }));

/* ------------------------------ Activity ----------------------------- */

const runActivity = demoTestRuns.slice(0, 6).map((run) => ({
  id: `act-${run.id}`,
  type: run.status === 'pass' ? 'run-passed' : 'run-failed',
  title: `${run.id} ${run.status === 'pass' ? 'passed' : 'failed'}`,
  description:
    run.failed === 0
      ? `${run.projectName}: all ${run.total} tests passed`
      : `${run.projectName}: ${run.failed} of ${run.total} tests failed`,
  timestamp: run.startedAt,
}));

const projectActivity = demoProjects
  .filter((p) => p.status === 'not-run')
  .map((p) => ({
    id: `act-${p.id}`,
    type: 'project-created',
    title: 'Project created',
    description: `${p.name}: waiting for test cases`,
    timestamp: p.createdAt,
  }));

export const demoActivity = [...runActivity, ...projectActivity]
  .sort((a, b) => b.timestamp - a.timestamp)
  .slice(0, 7);
