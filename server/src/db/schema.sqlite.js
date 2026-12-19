// SQLite schema (local development; the original database in server/data/testpilot.db).
// These migrations are unchanged from the SQLite-only version of TestPilot AI, so an
// existing local database is never altered by this code: it stays at schema version 5.
// Tracked with PRAGMA user_version. Do not edit an entry; append a new one if ever needed.
export const SQLITE_MIGRATIONS = [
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
];
