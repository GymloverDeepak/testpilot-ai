// Data access for projects and their repository analysis. All queries use
// bound parameters; never build SQL from user input.
import { getDb, now } from './database.js';

const parseJson = (value, fallback) => {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

/** Converts a joined database row into the API's camelCase project shape. */
function toProject(row, { includeStructure = false } = {}) {
  if (!row) return null;
  const project = {
    id: row.id,
    name: row.name,
    githubUrl: row.github_url,
    owner: row.owner,
    repositoryName: row.repository_name,
    applicationUrl: row.application_url,
    description: row.description,
    defaultBranch: row.default_branch,
    repositoryVisibility: row.repository_visibility,
    repositoryStatus: row.repository_status,
    documentationCount: row.documentation_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    repository: {
      analysisStatus: row.analysis_status ?? null,
      htmlUrl: row.html_url ?? null,
      description: row.repo_description ?? null,
      primaryLanguage: row.primary_language ?? null,
      stars: row.stars ?? null,
      pushedAt: row.pushed_at ?? null,
      analyzedAt: row.analyzed_at ?? null,
    },
  };

  if (includeStructure) {
    Object.assign(project.repository, {
      languages: parseJson(row.languages_json, {}),
      forks: row.forks,
      openIssues: row.open_issues,
      sizeKb: row.size_kb,
      archived: Boolean(row.archived),
      rootEntries: parseJson(row.root_entries_json, []),
      sourceFiles: parseJson(row.source_files_json, []),
      totalFiles: row.total_files,
      totalDirectories: row.total_directories,
      treeTruncated: Boolean(row.tree_truncated),
      errorMessage: row.error_message,
    });
  }
  return project;
}

const SUMMARY_SELECT = `
  SELECT p.*, a.status AS analysis_status, a.html_url, a.repo_description, a.primary_language,
         a.stars, a.pushed_at, a.analyzed_at
  FROM projects p
  LEFT JOIN repository_analyses a ON a.project_id = p.id`;

export function findAllProjects() {
  return getDb().prepare(`${SUMMARY_SELECT} ORDER BY p.created_at DESC, p.id DESC`).all().map((row) => toProject(row));
}

export function findProjectById(id) {
  const row = getDb()
    .prepare(
      `SELECT p.*, a.status AS analysis_status, a.*
       FROM projects p
       LEFT JOIN repository_analyses a ON a.project_id = p.id
       WHERE p.id = ?`
    )
    .get(id);
  // a.* includes project_id, which may be NULL without an analysis row; keep p.id.
  return row ? toProject({ ...row, id }, { includeStructure: true }) : null;
}

/** Finds a project by repository, case-insensitively (GitHub names are case-insensitive). */
export function findProjectByRepository(owner, repositoryName) {
  const row = getDb()
    .prepare('SELECT id, name FROM projects WHERE lower(owner) = lower(?) AND lower(repository_name) = lower(?)')
    .get(owner, repositoryName);
  return row || null;
}

/**
 * Inserts a project and its repository analysis in one transaction.
 * Returns the new project id. Throws the SQLite error on constraint violations
 * (e.g. SQLITE_CONSTRAINT_UNIQUE for a duplicate repository).
 */
export function insertProject(project, analysis, { afterInsert } = {}) {
  const db = getDb();
  const timestamp = now();

  return db.transaction(() => {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO projects (name, github_url, owner, repository_name, application_url, description,
                               default_branch, repository_visibility, repository_status, created_at, updated_at)
         VALUES (@name, @githubUrl, @owner, @repositoryName, @applicationUrl, @description,
                 @defaultBranch, @repositoryVisibility, @repositoryStatus, @createdAt, @updatedAt)`
      )
      .run({ ...project, createdAt: timestamp, updatedAt: timestamp });

    db.prepare(
      `INSERT INTO repository_analyses (project_id, status, html_url, repo_description, primary_language, languages_json,
                                        stars, forks, open_issues, size_kb, archived, pushed_at, root_entries_json,
                                        source_files_json, total_files, total_directories, tree_truncated,
                                        error_message, analyzed_at)
       VALUES (@projectId, @status, @htmlUrl, @description, @primaryLanguage, @languagesJson,
               @stars, @forks, @openIssues, @sizeKb, @archived, @pushedAt, @rootEntriesJson,
               @sourceFilesJson, @totalFiles, @totalDirectories, @treeTruncated,
               @errorMessage, @analyzedAt)`
    ).run({
      projectId: lastInsertRowid,
      status: analysis.status,
      htmlUrl: analysis.htmlUrl ?? null,
      description: analysis.description ?? null,
      primaryLanguage: analysis.primaryLanguage ?? null,
      languagesJson: JSON.stringify(analysis.languages || {}),
      stars: analysis.stars ?? null,
      forks: analysis.forks ?? null,
      openIssues: analysis.openIssues ?? null,
      sizeKb: analysis.sizeKb ?? null,
      archived: analysis.archived ? 1 : 0,
      pushedAt: analysis.pushedAt ?? null,
      rootEntriesJson: JSON.stringify(analysis.rootEntries || []),
      sourceFilesJson: JSON.stringify(analysis.sourceFiles || []),
      totalFiles: analysis.totalFiles ?? null,
      totalDirectories: analysis.totalDirectories ?? null,
      treeTruncated: analysis.treeTruncated ? 1 : 0,
      errorMessage: analysis.errorMessage || null,
      analyzedAt: timestamp,
    });

    // Optional extra rows that need the new id (e.g. login settings), in the same transaction.
    afterInsert?.(Number(lastInsertRowid));
    return Number(lastInsertRowid);
  })();
}

/** Deletes a project (documents and analysis cascade). Returns true if a row was deleted. */
export function deleteProjectById(id) {
  return getDb().prepare('DELETE FROM projects WHERE id = ?').run(id).changes > 0;
}
