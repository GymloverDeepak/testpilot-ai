// Pure functions that bucket real test runs (from GET /api/dashboard) for charts.
// Runs are shaped like { startedAt (ISO), passed, failed, blocked, skipped }.

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = (ts) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const time = (run) => new Date(run.startedAt).getTime();

/** Runs whose start time falls within the last `days` days (including today). */
export function runsInLastDays(runs, days, now = Date.now()) {
  const from = startOfDay(now) - (days - 1) * DAY_MS;
  return runs.filter((run) => time(run) >= from && time(run) <= now);
}

/** Sums the results of the given runs; every result is counted once. */
export function summarizeRuns(runs) {
  return runs.reduce(
    (acc, run) => ({
      runs: acc.runs + 1,
      total: acc.total + run.total,
      passed: acc.passed + run.passed,
      failed: acc.failed + run.failed,
      blocked: acc.blocked + run.blocked,
      skipped: acc.skipped + run.skipped,
    }),
    { runs: 0, total: 0, passed: 0, failed: 0, blocked: 0, skipped: 0 }
  );
}

/**
 * Buckets runs into chart points of { start, bucketDays, runs, passed, failed, blocked, skipped }
 * for the last `days` days: daily buckets up to 31 days, weekly beyond.
 */
export function buildTrendSeries(runs, days, now = Date.now()) {
  const bucketDays = days > 31 ? 7 : 1;
  const bucketCount = Math.ceil(days / bucketDays);
  const firstDay = startOfDay(now) - (days - 1) * DAY_MS;
  const buckets = Array.from({ length: bucketCount }, (_, i) => ({
    start: firstDay + i * bucketDays * DAY_MS,
    bucketDays,
    runs: 0,
    passed: 0,
    failed: 0,
    blocked: 0,
    skipped: 0,
  }));
  for (const run of runsInLastDays(runs, days, now)) {
    const bucket = buckets[Math.floor((time(run) - firstDay) / (bucketDays * DAY_MS))];
    if (!bucket) continue;
    bucket.runs += 1;
    for (const key of ['passed', 'failed', 'blocked', 'skipped']) bucket[key] += run[key];
  }
  return buckets;
}
