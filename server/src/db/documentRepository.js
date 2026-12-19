// Data access for project documentation metadata and extracted text.
import { dialect, getDb, now, transaction } from './database.js';
import ApiError from '../utils/ApiError.js';

/** API shape. stored_filename is internal and never returned to clients. */
const toDocument = (row) => ({
  id: row.id,
  projectId: row.project_id,
  originalFilename: row.original_filename,
  mimeType: row.mime_type,
  fileSize: row.file_size,
  extractedTextStatus: row.extracted_text_status,
  extractedCharCount: row.char_count ?? 0,
  createdAt: row.created_at,
});

const SELECT = `
  SELECT d.*, t.char_count
  FROM documents d
  LEFT JOIN document_texts t ON t.document_id = d.id`;

export async function findDocumentsByProject(projectId) {
  return (await getDb().prepare(`${SELECT} WHERE d.project_id = ? ORDER BY d.created_at, d.id`).all(projectId)).map(toDocument);
}

/** Returns the document plus its internal stored filename, or null. */
export async function findDocument(projectId, documentId) {
  const row = await getDb().prepare(`${SELECT} WHERE d.project_id = ? AND d.id = ?`).get(projectId, documentId);
  return row ? { ...toDocument(row), storedFilename: row.stored_filename } : null;
}

export async function countDocuments(projectId) {
  return (await getDb().prepare('SELECT COUNT(*) AS n FROM documents WHERE project_id = ?').get(projectId)).n;
}

/** Keeps projects.documentation_count in sync. Must run inside a transaction. */
async function syncCount(db, projectId) {
  await db.prepare(
    `UPDATE projects
     SET documentation_count = (SELECT COUNT(*) FROM documents WHERE project_id = ?), updated_at = ?
     WHERE id = ?`
  ).run(projectId, now(), projectId);
}

/**
 * Inserts documents and their extracted text atomically. Re-checks the
 * per-project limit inside the transaction so concurrent uploads cannot exceed it.
 * `docs`: [{ originalFilename, storedFilename, mimeType, fileSize, textStatus, text, truncated }]
 */
export async function insertDocuments(projectId, docs, maxDocuments) {
  return transaction(async (db) => {
    // Lock the project row so concurrent uploads to the same project are serialized
    // (SQLite already locks the whole database for the transaction).
    await db.prepare(`SELECT id FROM projects WHERE id = ?${dialect.forUpdate}`).get(projectId);
    const existing = (await db.prepare('SELECT COUNT(*) AS n FROM documents WHERE project_id = ?').get(projectId)).n;
    if (existing + docs.length > maxDocuments) {
      throw new ApiError(409, `A project can have at most ${maxDocuments} documents. It already has ${existing}.`, {
        code: 'DOCUMENT_LIMIT_REACHED',
      });
    }

    const insertDoc = db.prepare(
      `INSERT INTO documents (project_id, original_filename, stored_filename, mime_type, file_size,
                              extracted_text_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       RETURNING id`
    );
    const insertText = db.prepare(
      'INSERT INTO document_texts (document_id, content, char_count, truncated) VALUES (?, ?, ?, ?)'
    );

    const ids = [];
    for (const doc of docs) {
      const { lastInsertRowid } = await insertDoc.run(
        projectId,
        doc.originalFilename,
        doc.storedFilename,
        doc.mimeType,
        doc.fileSize,
        doc.textStatus,
        now()
      );
      if (doc.text) await insertText.run(lastInsertRowid, doc.text, doc.text.length, doc.truncated ? 1 : 0);
      ids.push(Number(lastInsertRowid));
    }

    await syncCount(db, projectId);
    return ids;
  });
}

/** Deletes one document; returns true if it existed. */
export async function deleteDocument(projectId, documentId) {
  return transaction(async (db) => {
    const deleted = (await db.prepare('DELETE FROM documents WHERE project_id = ? AND id = ?').run(projectId, documentId)).changes > 0;
    if (deleted) await syncCount(db, projectId);
    return deleted;
  });
}

/** All stored filenames for a project (used to clean up files on project deletion). */
export async function findStoredFilenames(projectId) {
  return (await getDb()
    .prepare('SELECT stored_filename FROM documents WHERE project_id = ?')
    .all(projectId))
    .map((r) => r.stored_filename);
}

/**
 * Documents with their extracted text, for building AI context. Server-internal:
 * the text is never returned by the documents API.
 */
export async function findDocumentTextsByProject(projectId) {
  return (await getDb()
    .prepare(
      `SELECT d.id, d.original_filename, d.mime_type, d.extracted_text_status, t.content, t.char_count, t.truncated
       FROM documents d
       LEFT JOIN document_texts t ON t.document_id = d.id
       WHERE d.project_id = ?
       ORDER BY d.created_at, d.id`
    )
    .all(projectId))
    .map((row) => ({
      id: row.id,
      filename: row.original_filename,
      mimeType: row.mime_type,
      textStatus: row.extracted_text_status,
      text: row.content || '',
      charCount: row.char_count ?? 0,
      truncatedAtUpload: Boolean(row.truncated),
    }));
}

/** Extracted text of one document (read-only view), or null when the document does not exist. */
export async function findDocumentText(projectId, documentId) {
  const row = await getDb()
    .prepare(
      `${SELECT.replace('t.char_count', 't.char_count, t.content, t.truncated')} WHERE d.project_id = ? AND d.id = ?`
    )
    .get(projectId, documentId);
  if (!row) return null;
  return { document: toDocument(row), text: row.content || '', truncatedAtUpload: Boolean(row.truncated) };
}
