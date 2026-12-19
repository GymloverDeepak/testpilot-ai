// Failure screenshots.
// - Local development (SQLite): PNG files in DATA_DIR/screenshots/project-<id>/run-<id>/result-<id>.png,
//   exactly as before. Only names matching that pattern inside the folder are ever read.
// - PostgreSQL (production): the image is stored in test_run_screenshots (deleted with its result),
//   because the host may have no persistent disk.
import fs from 'node:fs';
import path from 'node:path';

import env from '../config/env.js';
import { getDb, storesFilesOnDisk } from './database.js';

const SCREENSHOT_FILE = /^project-\d+\/run-\d+\/result-\d+\.png$/;

/** Absolute path of a stored screenshot name, only if it is a valid name inside the screenshots folder. */
function screenshotPath(relative) {
  if (!relative || !SCREENSHOT_FILE.test(relative)) return null;
  const root = path.resolve(env.screenshotsDir);
  const file = path.resolve(root, relative);
  return file.startsWith(root + path.sep) ? file : null;
}

/** Local mode: writes the PNG before the result row references it. */
export async function writeScreenshotFile(relative, data) {
  const file = screenshotPath(relative);
  if (!file) throw new Error('Invalid screenshot name');
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await fs.promises.writeFile(file, data);
}

/** PostgreSQL mode: stores the image in the given transaction. */
export async function insertScreenshotRow(tx, resultId, { data, contentType }, createdAt) {
  await tx
    .prepare(
      `INSERT INTO test_run_screenshots (result_id, content_type, byte_size, data, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (result_id) DO UPDATE
         SET content_type = EXCLUDED.content_type, byte_size = EXCLUDED.byte_size, data = EXCLUDED.data, created_at = EXCLUDED.created_at`
    )
    .run(resultId, contentType || 'image/png', data.length, data, createdAt);
}

/** The screenshot of a result as { contentType, data: Buffer }, or null when it is not available. */
export async function readScreenshot(resultId, relative) {
  if (!relative) return null;
  if (storesFilesOnDisk()) {
    const file = screenshotPath(relative);
    if (!file || !fs.existsSync(file)) return null;
    return { contentType: 'image/png', data: await fs.promises.readFile(file) };
  }
  const row = await getDb().prepare('SELECT content_type, data FROM test_run_screenshots WHERE result_id = ?').get(resultId);
  return row ? { contentType: row.content_type, data: Buffer.from(row.data) } : null;
}

/** Local mode: removes a project's screenshot folder (PostgreSQL rows are removed by cascade). */
export async function deleteProjectScreenshotFiles(projectId) {
  if (!storesFilesOnDisk()) return;
  await fs.promises.rm(path.join(env.screenshotsDir, `project-${projectId}`), { recursive: true, force: true });
}
