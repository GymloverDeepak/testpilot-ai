// Database connection for TestPilot AI. One code base, two environments:
//
// - Local development (no DATABASE_URL): the original SQLite database in
//   DATA_DIR/testpilot.db (server/data/ by default), exactly as before. Its schema is
//   created and upgraded only by the unchanged SQLite migrations (schema.sqlite.js).
// - Production (DATABASE_URL set, e.g. Neon): PostgreSQL over verified TLS. The
//   connection string stays on the server; it is never sent to the browser or logged.
// - Tests of the PostgreSQL dialect (DATABASE_DRIVER=pglite): an embedded PostgreSQL
//   (PGlite) in DATA_DIR/pgdata. Never used unless asked for explicitly.
//
// Repositories use a small async `prepare(sql).get/all/run` interface. Placeholders are
// `?` or `@name`; they are converted for each driver. Existing data is never dropped:
// schema changes are additive migrations, applied once.
import fs from 'node:fs';
import path from 'node:path';
import env from '../config/env.js';
import { SQLITE_MIGRATIONS } from './schema.sqlite.js';
import { POSTGRES_MIGRATIONS } from './schema.postgres.js';

/** Tables with an auto-increment / identity `id` column (used by the data migration). */
export const IDENTITY_TABLES = [
  'projects',
  'documents',
  'test_generations',
  'test_cases',
  'test_case_review_history',
  'test_runs',
  'test_run_results',
  'report_exports',
];

// PostgreSQL returns COUNT(*) as int8 and SUM() as NUMERIC; values here are far below 2^53.
const INT8 = 20;
const NUMERIC = 1700;
const toNumber = (value) => (value === null ? null : Number(value));

const normalize = (value) => (value === undefined ? null : typeof value === 'boolean' ? (value ? 1 : 0) : value);

/**
 * Converts `?` / `@name` placeholders to the driver's style (`$n` for PostgreSQL, `?` for
 * SQLite) and returns the matching value list. Quoted string literals are left alone.
 */
export function compile(sql, args, style = 'postgres') {
  const named = args.length === 1 && args[0] !== null && typeof args[0] === 'object' && !Array.isArray(args[0]) && !Buffer.isBuffer(args[0]);
  const values = [];
  const indexOfName = new Map();
  let positional = 0;
  const text = sql.replace(/'(?:[^']|'')*'|\?|@([A-Za-z_][A-Za-z0-9_]*)/g, (match, name) => {
    if (match.startsWith("'")) return match;
    if (match === '?') {
      if (named) throw new Error('Mixed ? and @name placeholders are not supported.');
      values.push(normalize(args[positional++]));
      return style === 'postgres' ? `$${values.length}` : '?';
    }
    if (!named) throw new Error(`Named placeholder @${name} needs an object of parameters.`);
    if (!(name in args[0])) throw new Error(`Missing SQL parameter @${name}.`);
    if (style !== 'postgres') {
      values.push(normalize(args[0][name])); // SQLite: one positional value per occurrence
      return '?';
    }
    if (!indexOfName.has(name)) {
      values.push(normalize(args[0][name]));
      indexOfName.set(name, values.length);
    }
    return `$${indexOfName.get(name)}`;
  });
  if (!named && positional !== args.length) throw new Error(`Expected ${positional} SQL parameters, got ${args.length}.`);
  return { text, values };
}

/** Builds the prepare/exec interface over a driver's `query(text, values)` and `exec(sql)`. */
function wrap(style, rawQuery, rawExec) {
  return {
    prepare(sql) {
      return {
        async all(...args) {
          const { text, values } = compile(sql, args, style);
          return (await rawQuery(text, values)).rows;
        },
        async get(...args) {
          const { text, values } = compile(sql, args, style);
          return (await rawQuery(text, values)).rows[0];
        },
        /** `{ changes, lastInsertRowid }`; lastInsertRowid comes from `RETURNING id` in the SQL. */
        async run(...args) {
          const { text, values } = compile(sql, args, style);
          const result = await rawQuery(text, values);
          return { changes: result.rowCount, lastInsertRowid: result.rows[0]?.id ?? null };
        },
      };
    },
    /** Runs SQL without parameters (may contain several statements). */
    exec: async (sql) => {
      await rawExec(sql);
    },
  };
}

/* ------------------------------ SQLite (local) ---------------------------- */

async function openSqlite() {
  let Database;
  try {
    ({ default: Database } = await import('better-sqlite3'));
  } catch {
    throw new Error('The local SQLite driver (better-sqlite3) is not installed. Run "npm install" in server/.');
  }
  fs.mkdirSync(env.dataDir, { recursive: true });
  fs.mkdirSync(env.uploadsDir, { recursive: true });

  const db = new Database(env.databaseFile);
  db.pragma('journal_mode = WAL'); // better concurrency and crash safety
  db.pragma('foreign_keys = ON'); // enforce REFERENCES / ON DELETE CASCADE
  db.pragma('busy_timeout = 5000');

  // Same migration procedure as before (PRAGMA user_version).
  const currentVersion = db.pragma('user_version', { simple: true });
  if (currentVersion > SQLITE_MIGRATIONS.length) {
    db.close();
    throw new Error(`Database schema version ${currentVersion} is newer than this code (${SQLITE_MIGRATIONS.length}). Refusing to start.`);
  }
  for (let version = currentVersion; version < SQLITE_MIGRATIONS.length; version++) {
    db.transaction(() => {
      db.exec(SQLITE_MIGRATIONS[version]);
      db.pragma(`user_version = ${version + 1}`);
    })();
  }

  // better-sqlite3 is synchronous: every statement completes before the next starts. A
  // transaction spans several awaits, so other statements wait until it has finished.
  let lock = Promise.resolve();
  let inTransaction = false;
  const query = (text, values) => {
    const statement = db.prepare(text);
    if (statement.reader) {
      const rows = statement.all(...values);
      return { rows, rowCount: rows.length };
    }
    const info = statement.run(...values);
    return { rows: [], rowCount: info.changes };
  };
  const outside = async (text, values) => {
    if (!inTransaction) return query(text, values);
    await lock;
    return outside(text, values);
  };

  return {
    kind: 'sqlite',
    db: wrap('sqlite', outside, async (sql) => {
      if (inTransaction) await lock;
      db.exec(sql);
    }),
    async transaction(fn) {
      let release;
      const previous = lock;
      lock = new Promise((resolve) => (release = resolve));
      await previous;
      inTransaction = true;
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(wrap('sqlite', async (text, values) => query(text, values), async (sql) => db.exec(sql)));
        db.exec('COMMIT');
        return result;
      } catch (err) {
        if (db.inTransaction) db.exec('ROLLBACK');
        throw err;
      } finally {
        inTransaction = false;
        release();
      }
    },
    schemaVersion: () => db.pragma('user_version', { simple: true }),
    async close() {
      await lock;
      db.close();
    },
  };
}

/* --------------------------- PostgreSQL (production) ---------------------- */

async function openPg() {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(INT8, toNumber);
  pg.types.setTypeParser(NUMERIC, toNumber);
  const pool = new pg.Pool({
    connectionString: env.databaseUrl,
    // Neon requires TLS; certificates are verified against the system CA store.
    ssl: env.databaseSsl ? { rejectUnauthorized: true } : false,
    max: env.databasePoolSize,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  });
  // An idle client can be closed by the server (e.g. Neon scaling to zero); the pool replaces it.
  pool.on('error', (err) => console.error('Database pool error:', err.message));
  const d = {
    kind: 'postgres',
    db: wrap('postgres', (text, values) => pool.query(text, values), (sql) => pool.query(sql)),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrap('postgres', (text, values) => client.query(text, values), (sql) => client.query(sql)));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
  await migratePostgres(d);
  return d;
}

/* ------------------------- PGlite (dialect tests only) -------------------- */

async function openPglite() {
  let PGlite;
  try {
    ({ PGlite } = await import('@electric-sql/pglite'));
  } catch {
    throw new Error('DATABASE_DRIVER=pglite needs the dev dependency @electric-sql/pglite ("npm install" in server/).');
  }
  const dir = path.join(env.dataDir, 'pgdata');
  fs.mkdirSync(dir, { recursive: true });
  const pglite = await PGlite.create(dir, { parsers: { [INT8]: toNumber, [NUMERIC]: toNumber } });
  const toResult = (r) => ({ rows: r.rows, rowCount: r.affectedRows ?? r.rows.length });
  const d = {
    kind: 'pglite',
    db: wrap('postgres', async (text, values) => toResult(await pglite.query(text, values)), (sql) => pglite.exec(sql)),
    // PGlite has a single connection and runs one transaction at a time.
    transaction: (fn) =>
      pglite.transaction((tx) => fn(wrap('postgres', async (text, values) => toResult(await tx.query(text, values)), (sql) => tx.exec(sql)))),
    close: () => pglite.close(),
  };
  await migratePostgres(d);
  return d;
}

/** Applies pending PostgreSQL migrations, one transaction each, tracked in schema_version. */
async function migratePostgres(d) {
  await d.db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  for (;;) {
    const current = (await d.db.prepare('SELECT version FROM schema_version LIMIT 1').get())?.version ?? 0;
    if (current > POSTGRES_MIGRATIONS.length) {
      throw new Error(`Database schema version ${current} is newer than this code (${POSTGRES_MIGRATIONS.length}). Refusing to start.`);
    }
    if (current === POSTGRES_MIGRATIONS.length) break;
    await d.transaction(async (tx) => {
      // Serializes concurrent starts (e.g. two instances during a deploy).
      if (d.kind === 'postgres') await tx.exec('LOCK TABLE schema_version IN EXCLUSIVE MODE');
      const locked = (await tx.prepare('SELECT version FROM schema_version LIMIT 1').get())?.version ?? 0;
      if (locked !== current) return; // migrated meanwhile by another instance; re-check
      await tx.exec(POSTGRES_MIGRATIONS[current]);
      if (current === 0) await tx.prepare('INSERT INTO schema_version (version) VALUES (?)').run(1);
      else await tx.prepare('UPDATE schema_version SET version = ?').run(current + 1);
    });
  }
  d.schemaVersion = async () => (await d.db.prepare('SELECT version FROM schema_version LIMIT 1').get())?.version ?? 0;
}

/* --------------------------------- Shared --------------------------------- */

/** Marks work interrupted by a server stop (generations and runs still "running" at startup). */
async function recoverInterrupted(d) {
  await d.db
    .prepare(
      `UPDATE test_generations
       SET generation_status = 'failed', error_message = 'Interrupted: the server stopped before generation finished.',
           completed_at = ?
       WHERE generation_status = 'running'`
    )
    .run(now());

  // Same for test runs: unfinished results are marked skipped, the run failed.
  const interrupted = await d.db.prepare("SELECT id FROM test_runs WHERE status = 'running'").all();
  if (!interrupted.length) return;
  await d.transaction(async (tx) => {
    const timestamp = now();
    for (const { id } of interrupted) {
      await tx
        .prepare(
          `UPDATE test_run_results SET status = 'SKIPPED', reason = 'Not executed: the server stopped during the run.', ended_at = ?
           WHERE run_id = ? AND status IN ('QUEUED', 'RUNNING')`
        )
        .run(timestamp, id);
      await tx
        .prepare(
          `UPDATE test_runs SET status = 'failed', error_message = 'Interrupted: the server stopped before the run finished.',
             completed_at = @timestamp,
             skipped = (SELECT COUNT(*) FROM test_run_results WHERE run_id = @id AND status = 'SKIPPED')
           WHERE id = @id`
        )
        .run({ timestamp, id });
    }
  });
}

let driver = null;
let opening = null;

/** Which engine this configuration uses: 'postgres' (DATABASE_URL), 'pglite' (tests) or 'sqlite' (default). */
export const configuredDriver = () => (env.databaseUrl ? 'postgres' : env.databaseDriver === 'pglite' ? 'pglite' : 'sqlite');

/** Opens (and if needed creates and migrates) the database. Safe to call repeatedly. */
export async function initDatabase() {
  if (driver) return driver.db;
  if (!opening) {
    opening = (async () => {
      const kind = configuredDriver();
      const d = kind === 'postgres' ? await openPg() : kind === 'pglite' ? await openPglite() : await openSqlite();
      try {
        await recoverInterrupted(d);
      } catch (err) {
        await d.close().catch(() => {});
        throw err;
      }
      driver = d;
      return d.db;
    })().finally(() => {
      opening = null;
    });
  }
  return opening;
}

/** The open database (call initDatabase() at startup first). */
export function getDb() {
  if (!driver) throw new Error('Database is not initialised. Call initDatabase() first.');
  return driver.db;
}

/** Runs `fn(tx)` in one transaction; `tx` has the same prepare/exec interface as getDb(). */
export function transaction(fn) {
  if (!driver) throw new Error('Database is not initialised. Call initDatabase() first.');
  return driver.transaction(fn);
}

/** 'sqlite', 'postgres' or 'pglite' (null before initDatabase). */
export const databaseKind = () => driver?.kind ?? null;

/** True when the database is PostgreSQL (Neon or PGlite). */
export const isPostgres = () => driver?.kind === 'postgres' || driver?.kind === 'pglite';

/**
 * True when screenshots and uploaded originals are kept as files in DATA_DIR (local SQLite,
 * as before). With PostgreSQL the host may have no persistent disk, so screenshots are stored
 * in the database and only the extracted text of uploads is kept.
 */
export const storesFilesOnDisk = () => driver?.kind === 'sqlite';

/** SQL fragments that differ between the two dialects. */
/** Removes repeated entries from a comma-separated list, keeping the first-seen order. */
export const uniqueList = (list) => (list == null ? list : [...new Set(String(list).split(','))].join(','));

export const dialect = {
  /** Case-insensitive LIKE (SQLite's LIKE already is; PostgreSQL needs ILIKE). */
  get ilike() {
    return isPostgres() ? 'ILIKE' : 'LIKE';
  },
  /**
   * Comma-separated values of a column in first-seen order. SQLite returns them
   * distinct; on PostgreSQL duplicates remain, so pass the result to uniqueList().
   */
  distinctList(column, orderBy) {
    return isPostgres() ? `string_agg(${column}, ',' ORDER BY ${orderBy})` : `group_concat(DISTINCT ${column})`;
  },
  /** Row lock inside a transaction (SQLite locks the whole database with BEGIN IMMEDIATE). */
  get forUpdate() {
    return isPostgres() ? ' FOR UPDATE' : '';
  },
};

/** Cheap connectivity check for the health endpoint. */
export async function pingDatabase() {
  if (!driver) throw new Error('Database is not initialised.');
  await driver.db.prepare('SELECT 1 AS ok').get();
  return { kind: driver.kind, schemaVersion: await driver.schemaVersion() };
}

export async function closeDatabase() {
  const d = driver;
  driver = null;
  if (d) await d.close();
}

/** True for a unique-constraint violation (PostgreSQL 23505, SQLite SQLITE_CONSTRAINT_UNIQUE). */
export const isUniqueViolation = (err) => err?.code === '23505' || err?.code === 'SQLITE_CONSTRAINT_UNIQUE';

/** ISO timestamp used for created_at / updated_at. */
export const now = () => new Date().toISOString();
