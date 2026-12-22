// SQLite connection and schema. The database file lives in server/data/
// (configurable with DATA_DIR) and is created on first start. Existing
// databases are never dropped or overwritten: tables are created with
// IF NOT EXISTS and future schema changes go through `MIGRATIONS`.
import fs from 'node:fs';
import Database from 'better-sqlite3';
import env from '../config/env.js';

// Each entry upgrades the schema by one version (tracked with PRAGMA user_version).
export const MIGRATIONS = [
  // Version 1: projects, repository analysis, documentation.
  `
  CREATE TABLE IF NOT EXISTS projects (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    name                  TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    github_url            TEXT    NOT NULL,
    owner                 TEXT    NOT NULL,
    repository_name       TEXT    NOT NULL,
    application_url       TEXT    NOT NULL,
    description           TEXT,
    default_branch        TEXT,
    repository_visibility TEXT    CHECK (repository_visibility IN ('public', 'private', 'internal')),
    repository_status     TEXT    NOT NULL DEFAULT 'pending'
                                  CHECK (repository_status IN ('pending', 'connected', 'partial', 'failed')),
    documentation_count   INTEGER NOT NULL DEFAULT 0 CHECK (documentation_count BETWEEN 0 AND 5),
    created_at            TEXT    NOT NULL,
    updated_at            TEXT    NOT NULL
  );

  -- One project per repository (GitHub names are case-insensitive).
  CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_repository
    ON projects (lower(owner), lower(repository_name));
  CREATE INDEX IF NOT EXISTS idx_projects_created_at ON projects (created_at);

  -- Metadata and file structure collected from GitHub (no repository code is stored or run).
  CREATE TABLE IF NOT EXISTS repository_analyses (
    project_id          INTEGER PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
    status              TEXT    NOT NULL CHECK (status IN ('completed', 'partial', 'empty', 'failed')),
    html_url            TEXT,
    repo_description    TEXT,
    primary_language    TEXT,
    languages_json      TEXT,
    stars               INTEGER,
    forks               INTEGER,
    open_issues         INTEGER,
    size_kb             INTEGER,
    archived            INTEGER NOT NULL DEFAULT 0,
    pushed_at           TEXT,
    root_entries_json   TEXT,
    source_files_json   TEXT,
    total_files         INTEGER,
    total_directories   INTEGER,
    tree_truncated      INTEGER NOT NULL DEFAULT 0,
    error_message       TEXT,
    analyzed_at         TEXT    NOT NULL
  );

  CREATE TABLE IF NOT EXISTS documents (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id            INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    original_filename     TEXT    NOT NULL,
    stored_filename       TEXT    NOT NULL UNIQUE,
    mime_type             TEXT    NOT NULL CHECK (mime_type IN ('application/pdf', 'text/plain', 'text/markdown')),
    file_size             INTEGER NOT NULL CHECK (file_size > 0),
    extracted_text_status TEXT    NOT NULL DEFAULT 'pending'
                                  CHECK (extracted_text_status IN ('pending', 'completed', 'truncated', 'empty', 'failed')),
    created_at            TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_documents_project_id ON documents (project_id);

  -- Extracted plain text, kept for a later AI analysis phase.
  CREATE TABLE IF NOT EXISTS document_texts (
    document_id INTEGER PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
    content     TEXT    NOT NULL,
    char_count  INTEGER NOT NULL,
    truncated   INTEGER NOT NULL DEFAULT 0
  );
  `,

  // Version 2: AI test case generation and human review.
  `
  -- One row per Gemini generation request. Stores counts and a context summary
  -- (document names and sizes), never document text or API keys.
  CREATE TABLE IF NOT EXISTS test_generations (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id        INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    model_name        TEXT    NOT NULL,
    generation_status TEXT    NOT NULL CHECK (generation_status IN ('running', 'completed', 'failed')),
    requested_count   INTEGER NOT NULL CHECK (requested_count BETWEEN 1 AND 30),
    generated_count   INTEGER NOT NULL DEFAULT 0,
    discarded_count   INTEGER NOT NULL DEFAULT 0,
    duplicate_count   INTEGER NOT NULL DEFAULT 0,
    categories_json   TEXT    NOT NULL,
    context_summary   TEXT,
    ai_notes          TEXT,
    error_message     TEXT,
    created_at        TEXT    NOT NULL,
    completed_at      TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_test_generations_project ON test_generations (project_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_test_generations_status ON test_generations (generation_status);

  CREATE TABLE IF NOT EXISTS test_cases (
    id                     INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id             INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    generation_id          INTEGER REFERENCES test_generations (id) ON DELETE SET NULL,
    title                  TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 150),
    description            TEXT    NOT NULL,
    category               TEXT    NOT NULL CHECK (category IN ('FUNCTIONAL', 'UI', 'FORM_VALIDATION', 'NEGATIVE',
                                                                'NAVIGATION', 'ERROR_HANDLING', 'SECURITY')),
    priority               TEXT    NOT NULL CHECK (priority IN ('HIGH', 'MEDIUM', 'LOW')),
    preconditions          TEXT    NOT NULL DEFAULT '',
    test_steps_json        TEXT    NOT NULL,
    expected_result        TEXT    NOT NULL,
    source_references_json TEXT    NOT NULL DEFAULT '[]',
    assumptions_json       TEXT    NOT NULL DEFAULT '[]',
    confidence             REAL    NOT NULL CHECK (confidence BETWEEN 0 AND 1),
    review_status          TEXT    NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING', 'APPROVED', 'REJECTED')),
    edited_at              TEXT,
    created_at             TEXT    NOT NULL,
    updated_at             TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_test_cases_project ON test_cases (project_id, review_status);
  CREATE INDEX IF NOT EXISTS idx_test_cases_generation ON test_cases (generation_id);

  CREATE TABLE IF NOT EXISTS test_case_review_history (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    test_case_id    INTEGER NOT NULL REFERENCES test_cases (id) ON DELETE CASCADE,
    action          TEXT    NOT NULL CHECK (action IN ('APPROVE', 'REJECT', 'EDIT')),
    previous_status TEXT    NOT NULL CHECK (previous_status IN ('PENDING', 'APPROVED', 'REJECTED')),
    new_status      TEXT    NOT NULL CHECK (new_status IN ('PENDING', 'APPROVED', 'REJECTED')),
    changed_at      TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_review_history_test_case ON test_case_review_history (test_case_id, changed_at);
  `,
  // Version 3: functional module and test data per test case (additive; existing rows get '').
  `
  ALTER TABLE test_cases ADD COLUMN module TEXT NOT NULL DEFAULT '';
  ALTER TABLE test_cases ADD COLUMN test_data TEXT NOT NULL DEFAULT '';
  `,
  // Version 4: Playwright test runs and per-test-case results (Phase 5).
  `
  CREATE TABLE IF NOT EXISTS test_runs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    status          TEXT    NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
    browser         TEXT    NOT NULL,
    target_url      TEXT    NOT NULL,
    adapter_id      TEXT    NOT NULL,
    total           INTEGER NOT NULL DEFAULT 0,
    passed          INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    blocked         INTEGER NOT NULL DEFAULT 0,
    skipped         INTEGER NOT NULL DEFAULT 0,
    settings_json   TEXT    NOT NULL DEFAULT '{}',
    error_message   TEXT,
    cancel_requested INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL,
    started_at      TEXT    NOT NULL,
    completed_at    TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_test_runs_project ON test_runs (project_id, created_at);

  CREATE TABLE IF NOT EXISTS test_run_results (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id           INTEGER NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
    test_case_id     INTEGER NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
    position         INTEGER NOT NULL,
    status           TEXT    NOT NULL CHECK (status IN ('QUEUED', 'RUNNING', 'PASSED', 'FAILED', 'BLOCKED', 'SKIPPED')),
    title            TEXT    NOT NULL,
    module           TEXT    NOT NULL DEFAULT '',
    expected_result  TEXT    NOT NULL,
    scenario_id      TEXT,
    scenario_title   TEXT,
    actual_result    TEXT,
    reason           TEXT,
    error_details    TEXT,
    checks_json      TEXT    NOT NULL DEFAULT '[]',
    logs_json        TEXT    NOT NULL DEFAULT '[]',
    screenshot_file  TEXT,
    started_at       TEXT,
    ended_at         TEXT,
    duration_ms      INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_run_results_run ON test_run_results (run_id, position);
  CREATE INDEX IF NOT EXISTS idx_run_results_test_case ON test_run_results (test_case_id);
  `,
  // v5: log of generated report files (for the dashboard's activity feed). Additive only.
  `
  CREATE TABLE IF NOT EXISTS report_exports (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id     INTEGER NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
    format     TEXT    NOT NULL CHECK (format IN ('pdf', 'xlsx', 'csv')),
    created_at TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_report_exports_run ON report_exports (run_id);
  `,
  // v6: Word (.docx) documentation. SQLite cannot alter a CHECK constraint, so the
  // documents table is rebuilt (SQLite's documented 12-step procedure, with foreign
  // keys off so document_texts rows are kept). Every row, ID and the AUTOINCREMENT
  // counter are preserved; only the allowed MIME types change.
  {
    foreignKeysOff: true,
    sql: `
  CREATE TABLE documents_v6 (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id            INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    original_filename     TEXT    NOT NULL,
    stored_filename       TEXT    NOT NULL UNIQUE,
    mime_type             TEXT    NOT NULL CHECK (mime_type IN ('application/pdf', 'text/plain', 'text/markdown',
                                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
    file_size             INTEGER NOT NULL CHECK (file_size > 0),
    extracted_text_status TEXT    NOT NULL DEFAULT 'pending'
                                  CHECK (extracted_text_status IN ('pending', 'completed', 'truncated', 'empty', 'failed')),
    created_at            TEXT    NOT NULL
  );
  INSERT INTO documents_v6 (id, project_id, original_filename, stored_filename, mime_type, file_size, extracted_text_status, created_at)
    SELECT id, project_id, original_filename, stored_filename, mime_type, file_size, extracted_text_status, created_at FROM documents;
  -- Keep the ID counter: IDs of deleted documents are never reused.
  DELETE FROM sqlite_sequence WHERE name = 'documents_v6';
  INSERT INTO sqlite_sequence (name, seq)
    SELECT 'documents_v6', MAX(COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'documents'), 0),
                               COALESCE((SELECT MAX(id) FROM documents_v6), 0));
  DROP TABLE documents;
  ALTER TABLE documents_v6 RENAME TO documents;
  CREATE INDEX IF NOT EXISTS idx_documents_project_id ON documents (project_id);
  `,
  },

  // v7: optional login settings per project ("With Authentication" mode). A row exists only
  // when authentication is enabled; projects without a row keep the existing behaviour.
  // Username and password are stored encrypted (AES-256-GCM, utils/credentialCrypto.js),
  // never in plaintext. Additive only: no existing table or row is changed.
  `
  CREATE TABLE IF NOT EXISTS project_auth_settings (
    project_id          INTEGER PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
    login_url           TEXT    NOT NULL,
    username_encrypted  TEXT    NOT NULL,
    password_encrypted  TEXT    NOT NULL,
    username_selector   TEXT,
    password_selector   TEXT,
    submit_selector     TEXT,
    success_check       TEXT,
    created_at          TEXT    NOT NULL,
    updated_at          TEXT    NOT NULL
  );
  `,
];

let db = null;

/** Opens (and if needed creates and migrates) the database. Safe to call repeatedly. */
export function initDatabase() {
  if (db) return db;

  fs.mkdirSync(env.dataDir, { recursive: true });
  fs.mkdirSync(env.uploadsDir, { recursive: true });

  db = new Database(env.databaseFile);
  db.pragma('journal_mode = WAL'); // better concurrency and crash safety
  db.pragma('foreign_keys = ON'); // enforce REFERENCES / ON DELETE CASCADE
  db.pragma('busy_timeout = 5000');

  const currentVersion = db.pragma('user_version', { simple: true });
  for (let version = currentVersion; version < MIGRATIONS.length; version++) {
    const migration = typeof MIGRATIONS[version] === 'string' ? { sql: MIGRATIONS[version] } : MIGRATIONS[version];
    // Table rebuilds need foreign keys off (it cannot change inside a transaction);
    // integrity is checked before commit and enforcement is switched back on after.
    if (migration.foreignKeysOff) db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(migration.sql);
        if (migration.foreignKeysOff) {
          const problems = db.pragma('foreign_key_check');
          if (problems.length) throw new Error(`Migration ${version + 1} would break ${problems.length} foreign key reference(s).`);
        }
        db.pragma(`user_version = ${version + 1}`);
      })();
    } finally {
      if (migration.foreignKeysOff) db.pragma('foreign_keys = ON');
    }
  }

  // A generation still "running" at startup was interrupted by a server stop.
  db.prepare(
    `UPDATE test_generations
     SET generation_status = 'failed', error_message = 'Interrupted: the server stopped before generation finished.',
         completed_at = ?
     WHERE generation_status = 'running'`
  ).run(now());

  // Same for test runs: unfinished results are marked skipped, the run failed.
  const interrupted = db.prepare("SELECT id FROM test_runs WHERE status = 'running'").all();
  if (interrupted.length) {
    db.transaction(() => {
      const timestamp = now();
      for (const { id } of interrupted) {
        db.prepare(
          `UPDATE test_run_results SET status = 'SKIPPED', reason = 'Not executed: the server stopped during the run.', ended_at = ?
           WHERE run_id = ? AND status IN ('QUEUED', 'RUNNING')`
        ).run(timestamp, id);
        db.prepare(
          `UPDATE test_runs SET status = 'failed', error_message = 'Interrupted: the server stopped before the run finished.',
             completed_at = ?,
             skipped = (SELECT COUNT(*) FROM test_run_results WHERE run_id = ? AND status = 'SKIPPED')
           WHERE id = ?`
        ).run(timestamp, id, id);
      }
    })();
  }
  return db;
}

/** The open database connection. */
export function getDb() {
  return db || initDatabase();
}

export function closeDatabase() {
  if (db) {
    db.close();
    db = null;
  }
}

/** ISO timestamp used for created_at / updated_at. */
export const now = () => new Date().toISOString();
