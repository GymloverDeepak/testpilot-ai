// Data access for project login settings (table project_auth_settings).
// Values arrive here already encrypted; this module never sees plaintext secrets.
import { getDb, now } from './database.js';

const toRow = (row) =>
  row && {
    projectId: row.project_id,
    loginUrl: row.login_url,
    usernameEncrypted: row.username_encrypted,
    passwordEncrypted: row.password_encrypted,
    usernameSelector: row.username_selector,
    passwordSelector: row.password_selector,
    submitSelector: row.submit_selector,
    successCheck: row.success_check,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

export function findAuthSettings(projectId) {
  return toRow(getDb().prepare('SELECT * FROM project_auth_settings WHERE project_id = ?').get(projectId)) || null;
}

/** Inserts or replaces the settings of one project. */
export function saveAuthSettings(projectId, settings) {
  const timestamp = now();
  getDb()
    .prepare(
      `INSERT INTO project_auth_settings (project_id, login_url, username_encrypted, password_encrypted, username_selector,
                                          password_selector, submit_selector, success_check, created_at, updated_at)
       VALUES (@projectId, @loginUrl, @usernameEncrypted, @passwordEncrypted, @usernameSelector,
               @passwordSelector, @submitSelector, @successCheck, @timestamp, @timestamp)
       ON CONFLICT (project_id) DO UPDATE SET
         login_url = excluded.login_url, username_encrypted = excluded.username_encrypted,
         password_encrypted = excluded.password_encrypted, username_selector = excluded.username_selector,
         password_selector = excluded.password_selector, submit_selector = excluded.submit_selector,
         success_check = excluded.success_check, updated_at = excluded.updated_at`
    )
    .run({ projectId, ...settings, timestamp });
}

/** Returns true when settings were removed. */
export function deleteAuthSettings(projectId) {
  return getDb().prepare('DELETE FROM project_auth_settings WHERE project_id = ?').run(projectId).changes > 0;
}
