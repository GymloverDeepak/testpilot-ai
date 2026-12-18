// Pure functions that summarize test runs. They work on any array of runs
// shaped like { startedAt, total, passed, failed }, so they will keep working
// when demo data is replaced by real API responses.

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = (ts) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Sums passed/failed tests across runs. */
export function summarizeRuns(runs) {
  return runs.reduce(
    (acc, run) => ({
      runs: acc.runs + 1,
      total: acc.total + run.total,
      passed: acc.passed + run.passed,
      failed: acc.failed + run.failed,
    }),
    { runs: 0, total: 0, passed: 0, failed: 0 }
  );
}

/** Runs whose start time falls within the last `days` days (including today). */
export function runsInLastDays(runs, days, now = Date.now()) {
  const from = startOfDay(now) - (days - 1) * DAY_MS;
  return runs.filter((run) => run.startedAt >= from && run.startedAt <= now);
}

/** Runs in the `days`-day window immediately before the last `days` days. */
export function runsInPreviousDays(runs, days, now = Date.now()) {
  const to = startOfDay(now) - (days - 1) * DAY_MS;
  const from = to - days * DAY_MS;
  return runs.filter((run) => run.startedAt >= from && run.startedAt < to);
}

/** Percentage change from `previous` to `current`, or null when there is no baseline. */
export function percentChange(current, previous) {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}

/**
 * Buckets runs into chart points of { start, passed, failed, runs } for the
 * last `days` days. Uses daily buckets up to 31 days and weekly buckets beyond.
 */
export function buildTrendSeries(runs, days, now = Date.now()) {
  const bucketDays = days > 31 ? 7 : 1;
  const bucketCount = Math.ceil(days / bucketDays);
  const firstDay = startOfDay(now) - (days - 1) * DAY_MS;

  const buckets = Array.from({ length: bucketCount }, (_, i) => ({
    start: firstDay + i * bucketDays * DAY_MS,
    bucketDays,
    passed: 0,
    failed: 0,
    runs: 0,
  }));

  for (const run of runsInLastDays(runs, days, now)) {
    const index = Math.floor((run.startedAt - firstDay) / (bucketDays * DAY_MS));
    const bucket = buckets[index];
    if (!bucket) continue;
    bucket.passed += run.passed;
    bucket.failed += run.failed;
    bucket.runs += 1;
  }

  return buckets;
}
