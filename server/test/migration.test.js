// Schema v6 (Word .docx documents): upgrading an existing v5 database keeps every
// row, ID, counter and relationship, and only widens the allowed MIME types.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

import { useTempDataDir } from './helpers.js';

const dataDir = useTempDataDir('migration');
const { default: env } = await import('../src/config/env.js');
const { MIGRATIONS, initDatabase, closeDatabase, getDb } = await import('../src/db/database.js');

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const t = '2026-01-01T00:00:00.000Z';

after(() => {
  closeDatabase();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Creates a database exactly as version 5 of the app left it, with data. */
function createV5Database(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  for (const sql of MIGRATIONS.slice(0, 5)) db.exec(sql);
  db.pragma('user_version = 5');
  const project = db
    .prepare(
      `INSERT INTO projects (name, github_url, owner, repository_name, application_url, default_branch, repository_status, documentation_count, created_at, updated_at)
       VALUES ('Shop', 'https://github.com/o/shop', 'o', 'shop', 'https://shop.example/', 'main', 'connected', 2, ?, ?)`
    )
    .run(t, t).lastInsertRowid;
  const insertDoc = db.prepare(
    `INSERT INTO documents (project_id, original_filename, stored_filename, mime_type, file_size, extracted_text_status, created_at)
     VALUES (?, ?, ?, ?, ?, 'completed', ?)`
  );
  const ids = [
    insertDoc.run(project, 'spec.pdf', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.pdf', 'application/pdf', 100, t).lastInsertRowid,
    insertDoc.run(project, 'removed.txt', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.txt', 'text/plain', 5, t).lastInsertRowid,
    insertDoc.run(project, 'guide.md', 'cccccccc-cccc-cccc-cccc-cccccccccccc.md', 'text/markdown', 50, t).lastInsertRowid,
  ];
  const insertText = db.prepare('INSERT INTO document_texts (document_id, content, char_count) VALUES (?, ?, ?)');
  insertText.run(ids[0], 'PDF requirement text', 20);
  insertText.run(ids[2], 'Markdown guide text', 19);
  db.prepare('DELETE FROM documents WHERE id = ?').run(ids[1]); // counter now ahead of MAX(id)
  db.close();
  return { project: Number(project), keptIds: [Number(ids[0]), Number(ids[2])], deletedId: Number(ids[1]) };
}

test('v5 -> v7 keeps all documents, texts, IDs and the ID counter; allows DOCX; foreign keys still cascade', () => {
  const seeded = createV5Database(env.databaseFile);
  const before = new Database(env.databaseFile, { readonly: true });
  const snapshot = (db) => ({
    documents: db.prepare('SELECT * FROM documents ORDER BY id').all(),
    texts: db.prepare('SELECT * FROM document_texts ORDER BY document_id').all(),
    projects: db.prepare('SELECT * FROM projects ORDER BY id').all(),
    sequence: db.prepare('SELECT name, seq FROM sqlite_sequence ORDER BY name').all(),
  });
  const old = snapshot(before);
  before.close();
  assert.equal(old.documents.length, 2);

  initDatabase();
  const db = getDb();
  assert.equal(db.pragma('user_version', { simple: true }), MIGRATIONS.length);
  assert.equal(MIGRATIONS.length, 7); // v7 adds project_auth_settings (additive)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'project_auth_settings'").get().n, 1);
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1, 'foreign keys back on');
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
  assert.deepEqual(db.pragma('foreign_key_check'), []);

  const now = snapshot(db);
  assert.deepEqual(now.documents, old.documents, 'document rows unchanged');
  assert.deepEqual(now.texts, old.texts, 'extracted texts unchanged');
  assert.deepEqual(now.projects, old.projects, 'projects unchanged');
  assert.deepEqual(now.sequence, old.sequence, 'ID counters unchanged');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'documents_v6'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'idx_documents_project_id'").get().n, 1);

  // DOCX is now allowed, other types are still refused, and deleted IDs are not reused.
  const insert = db.prepare(
    `INSERT INTO documents (project_id, original_filename, stored_filename, mime_type, file_size, extracted_text_status, created_at)
     VALUES (?, ?, ?, ?, 10, 'completed', ?)`
  );
  const docxId = Number(insert.run(seeded.project, 'req.docx', 'dddddddd-dddd-dddd-dddd-dddddddddddd.docx', DOCX_MIME, t).lastInsertRowid);
  assert.ok(docxId > seeded.deletedId, `new id ${docxId} is after the deleted id ${seeded.deletedId}`);
  assert.throws(() => insert.run(seeded.project, 'x.exe', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee.exe', 'application/x-msdownload', t), /CHECK constraint/);

  // The relationship document_texts -> documents still cascades, and projects -> documents too.
  db.prepare('INSERT INTO document_texts (document_id, content, char_count) VALUES (?, ?, ?)').run(docxId, 'Word text', 9);
  assert.throws(() => db.prepare('INSERT INTO document_texts (document_id, content, char_count) VALUES (999999, ?, 1)').run('x'), /FOREIGN KEY/);
  // v7: login settings belong to one project and are deleted with it.
  db.prepare(
    `INSERT INTO project_auth_settings (project_id, login_url, username_encrypted, password_encrypted, created_at, updated_at)
     VALUES (?, 'https://example.com/login', 'v1:x', 'v1:y', ?, ?)`
  ).run(seeded.project, t, t);
  db.prepare('DELETE FROM projects WHERE id = ?').run(seeded.project);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM project_auth_settings').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM documents').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM document_texts').get().n, 0);

  // Opening again does not migrate twice.
  closeDatabase();
  initDatabase();
  assert.equal(getDb().pragma('user_version', { simple: true }), 7);
});
