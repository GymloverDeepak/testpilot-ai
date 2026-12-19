// One-off copy of a TestPilot AI SQLite database into an EMPTY PostgreSQL database
// (Neon), keeping every ID, then a full verification of the result.
//
//   node scripts/migrate-sqlite-to-postgres.js --source <copy.db> --expect-db <name>
//        --env-file <path/to/.env> --url-var <VAR>      (PostgreSQL, e.g. Neon direct URL)
//   node scripts/migrate-sqlite-to-postgres.js --source <copy.db> --pglite <dir>   (local rehearsal)
//   add --verify-only to re-run the verification without writing.
//   add --report <file.json> to save the full results.
//
// Safety:
// - The source is opened read-only and should be a backup COPY, never the live file.
// - The connection string is read from the env file named on the command line and is
//   never printed. Use the DIRECT (non-pooled) URL for this script.
// - The target database name must equal --expect-db, and every table must be empty,
//   otherwise nothing is written. All rows are inserted in one transaction.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// Parent tables before children (foreign key order).
const TABLES = [
  'projects',
  'repository_analyses',
  'documents',
  'document_texts',
  'test_generations',
  'test_cases',
  'test_case_review_history',
  'test_runs',
  'test_run_results',
  'report_exports',
];
const PRIMARY_KEY = { repository_analyses: 'project_id', document_texts: 'document_id' };
const pk = (t) => PRIMARY_KEY[t] || 'id';

// Foreign keys to check for orphans after the copy: [table, column, parent table].
const FOREIGN_KEYS = [
  ['repository_analyses', 'project_id', 'projects'],
  ['documents', 'project_id', 'projects'],
  ['document_texts', 'document_id', 'documents'],
  ['test_generations', 'project_id', 'projects'],
  ['test_cases', 'project_id', 'projects'],
  ['test_cases', 'generation_id', 'test_generations'],
  ['test_case_review_history', 'test_case_id', 'test_cases'],
  ['test_runs', 'project_id', 'projects'],
  ['test_run_results', 'run_id', 'test_runs'],
  ['test_run_results', 'test_case_id', 'test_cases'],
  ['report_exports', 'run_id', 'test_runs'],
];

function args() {
  const out = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`Unexpected argument: ${a}`);
    const key = a.slice(2);
    if (key === 'verify-only') out[key] = true;
    else out[key] = argv[++i];
  }
  return out;
}

/** Reads one variable from a dotenv file without printing anything. */
function readEnvVar(file, name) {
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && m[1] === name) return m[2].replace(/^(['"])(.*)\1$/, '$2').trim();
  }
  return '';
}

/** Canonical form of a value, identical for SQLite and PostgreSQL results. */
function canon(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') return Number(v);
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return `bytes:${Buffer.from(v).toString('base64')}`;
  return v;
}
const canonRow = (row, cols) => cols.map((c) => canon(row[c]));
const sha = (rows) => crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');

async function main() {
  const opt = args();
  if (!opt.source) throw new Error('--source <sqlite file> is required');
  if (!opt.pglite && !(opt['env-file'] && opt['url-var'] && opt['expect-db'])) {
    throw new Error('Give --pglite <dir>, or --env-file, --url-var and --expect-db for PostgreSQL.');
  }

  // ----- source (read-only) -----
  const src = new DatabaseSync(opt.source, { readOnly: true });
  const integrity = src.prepare('PRAGMA integrity_check').get().integrity_check;
  const userVersion = src.prepare('PRAGMA user_version').get().user_version;
  if (integrity !== 'ok') throw new Error(`Source integrity_check failed: ${integrity}`);
  if (userVersion !== 5) throw new Error(`Source schema version is ${userVersion}, expected 5`);
  const seq = Object.fromEntries(src.prepare('SELECT name, seq FROM sqlite_sequence').all().map((r) => [r.name, Number(r.seq)]));
  const source = {};
  for (const t of TABLES) {
    const cols = src.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
    const rows = src.prepare(`SELECT * FROM ${t} ORDER BY ${pk(t)}`).all();
    source[t] = { cols, rows };
  }
  src.close();

  // ----- target -----
  if (opt.pglite) {
    process.env.DATABASE_DRIVER = 'pglite';
    process.env.DATA_DIR = opt.pglite;
    process.env.DATABASE_URL = '';
  } else {
    const url = readEnvVar(opt['env-file'], opt['url-var']);
    if (!/^postgres(ql)?:\/\//.test(url)) throw new Error(`${opt['url-var']} is missing or not a postgresql:// URL in the env file.`);
    if (/-pooler\./.test(new URL(url).hostname)) throw new Error('Use the DIRECT connection string for migration, not the pooled one.');
    process.env.DATABASE_URL = url;
    process.env.DATABASE_DRIVER = '';
    process.env.DATABASE_POOL_SIZE = '2';
  }
  const db = await import('../src/db/database.js');
  await db.initDatabase();
  const q = (sql, ...a) => db.getDb().prepare(sql);
  const target = await q('SELECT current_database() AS name, version() AS version').get();
  const schemaVersion = (await q('SELECT MAX(version) AS v FROM schema_version').get()).v;
  console.log(`Target: ${db.databaseKind()} database "${target.name}" (${String(target.version).split(' on ')[0]}), schema v${schemaVersion}`);
  if (!opt.pglite && target.name !== opt['expect-db']) {
    throw new Error(`Connected to database "${target.name}", expected "${opt['expect-db']}". Nothing written.`);
  }

  // Target columns must match the source columns exactly.
  for (const t of TABLES) {
    const cols = (await q(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? ORDER BY ordinal_position`).all(t)).map((r) => r.c);
    const missing = source[t].cols.filter((c) => !cols.includes(c));
    const extra = cols.filter((c) => !source[t].cols.includes(c));
    if (missing.length || extra.length) throw new Error(`Column mismatch in ${t}: missing ${missing}, extra ${extra}`);
  }

  // ----- copy -----
  if (!opt['verify-only']) {
    const nonEmpty = [];
    for (const t of [...TABLES, 'test_run_screenshots']) {
      const n = (await q(`SELECT COUNT(*) AS n FROM ${t}`).get()).n;
      if (n) nonEmpty.push(`${t}=${n}`);
    }
    if (nonEmpty.length) throw new Error(`Target is not empty (${nonEmpty.join(', ')}). Nothing written.`);

    const started = Date.now();
    await db.transaction(async (tx) => {
      for (const t of TABLES) {
        const { cols, rows } = source[t];
        // Multi-row INSERTs, 50 rows per statement, explicit IDs kept.
        for (let i = 0; i < rows.length; i += 50) {
          const chunk = rows.slice(i, i + 50);
          const values = chunk.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ');
          const params = chunk.flatMap((r) => cols.map((c) => canon(r[c])));
          await tx.prepare(`INSERT INTO ${t} (${cols.join(', ')}) VALUES ${values}`).run(...params);
        }
      }
      for (const t of db.IDENTITY_TABLES) {
        const maxId = Number((await tx.prepare(`SELECT COALESCE(MAX(id), 0) AS m FROM ${t}`).get()).m);
        const next = Math.max(seq[t] || 0, maxId);
        if (next > 0) await tx.prepare(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), ${next}, true) AS v`).get();
      }
    });
    console.log(`Copied ${TABLES.reduce((n, t) => n + source[t].rows.length, 0)} rows in one transaction (${Date.now() - started} ms).`);
  }

  // ----- verification (fresh reads) -----
  const report = { target: { kind: db.databaseKind(), name: target.name, schemaVersion }, source: { file: opt.source, integrity, userVersion }, tables: [], foreignKeys: [], counters: [], ok: true };
  for (const t of TABLES) {
    const { cols, rows } = source[t];
    const pgRows = await q(`SELECT ${cols.join(', ')} FROM ${t} ORDER BY ${pk(t)}`).all();
    const a = rows.map((r) => canonRow(r, cols));
    const b = pgRows.map((r) => canonRow(r, cols));
    const idsA = rows.map((r) => Number(r[pk(t)]));
    const idsB = pgRows.map((r) => Number(r[pk(t)]));
    const diffRows = a.filter((r, i) => JSON.stringify(r) !== JSON.stringify(b[i])).length;
    const entry = {
      table: t,
      sqliteRows: rows.length,
      postgresRows: pgRows.length,
      idsMatch: JSON.stringify(idsA) === JSON.stringify(idsB),
      ids: idsA.length <= 12 ? idsA.join(',') : `${idsA[0]}..${idsA.at(-1)}`,
      sqliteChecksum: sha(a).slice(0, 16),
      postgresChecksum: sha(b).slice(0, 16),
      differingRows: diffRows,
    };
    entry.ok = entry.sqliteRows === entry.postgresRows && entry.idsMatch && entry.sqliteChecksum === entry.postgresChecksum && diffRows === 0;
    report.ok &&= entry.ok;
    report.tables.push(entry);
  }
  for (const [t, c, parent] of FOREIGN_KEYS) {
    const orphans = Number((await q(`SELECT COUNT(*) AS n FROM ${t} x WHERE x.${c} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${parent} p WHERE p.id = x.${c})`).get()).n);
    const linked = Number((await q(`SELECT COUNT(*) AS n FROM ${t} WHERE ${c} IS NOT NULL`).get()).n);
    report.foreignKeys.push({ fk: `${t}.${c} -> ${parent}.id`, linkedRows: linked, orphans, ok: orphans === 0 });
    report.ok &&= orphans === 0;
  }
  for (const t of db.IDENTITY_TABLES) {
    const maxId = Math.max(0, ...source[t].rows.map((r) => Number(r.id)));
    const expected = Math.max(seq[t] || 0, maxId) + 1;
    const s = await q(`SELECT last_value AS v, is_called AS c FROM ${(await q(`SELECT pg_get_serial_sequence('${t}', 'id') AS s`).get()).s}`).get();
    const next = s.c ? Number(s.v) + 1 : Number(s.v);
    report.counters.push({ table: t, sqliteSequence: seq[t] ?? null, maxId, expectedNextId: expected, postgresNextId: next, ok: next === expected });
    report.ok &&= next === expected;
  }
  const running = Number((await q(`SELECT COUNT(*) AS n FROM test_runs WHERE status = 'running'`).get()).n);
  report.runningRuns = running;

  console.table(report.tables.map(({ table, sqliteRows, postgresRows, idsMatch, sqliteChecksum, postgresChecksum, ok }) => ({ table, sqliteRows, postgresRows, idsMatch, sqliteChecksum, postgresChecksum, ok })));
  console.table(report.foreignKeys);
  console.table(report.counters);
  console.log(`Runs still marked running: ${running}`);
  console.log(report.ok ? 'VERIFICATION PASSED' : 'VERIFICATION FAILED');
  if (opt.report) fs.writeFileSync(opt.report, JSON.stringify(report, null, 2));
  await db.closeDatabase();
  process.exitCode = report.ok ? 0 : 1;
}

main().catch((err) => {
  // Never print connection strings: messages here come from our own checks or the driver.
  console.error(`Migration stopped: ${String(err.message).replace(/postgres(ql)?:\/\/\S+/g, '<redacted>')}`);
  process.exitCode = 1;
});
