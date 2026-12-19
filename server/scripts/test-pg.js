// Runs the test suite on the PostgreSQL dialect (embedded PGlite, no server or account needed).
// `npm test` runs the same suite on SQLite, the local development database.
import { spawnSync } from 'node:child_process';

const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'test/**/*.test.js'], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_DRIVER: 'pglite', DATABASE_URL: '' },
});
process.exit(result.status ?? 1);
