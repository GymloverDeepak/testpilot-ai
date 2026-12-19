// Documentation uploads: validation by content (not just extension), safe
// random storage names inside a per-project folder, and text extraction.
// Files are never served back or executed, and file paths never leave the server.
// Only the extracted text (stored in the database) is used by the application. Local
// development (SQLite) also keeps the original file in DATA_DIR/uploads, as before; with
// PostgreSQL (production, possibly without a persistent disk) the original is not kept.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import * as documents from '../db/documentRepository.js';
import { findProjectById } from '../db/projectRepository.js';
import { storesFilesOnDisk } from '../db/database.js';
import { extractText } from './textExtraction.service.js';

export const MAX_DOCUMENT_SIZE_MB = 10;
export const MAX_DOCUMENT_SIZE_BYTES = MAX_DOCUMENT_SIZE_MB * 1024 * 1024;
export const MAX_DOCUMENTS_PER_PROJECT = 5;

const TYPES = {
  pdf: { mimeType: 'application/pdf', kind: 'pdf' },
  txt: { mimeType: 'text/plain', kind: 'text' },
  md: { mimeType: 'text/markdown', kind: 'text' },
  markdown: { mimeType: 'text/markdown', kind: 'text' },
};
const STORED_EXTENSION = { 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/markdown': 'md' };
const STORED_NAME_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|txt|md)$/;

/* ------------------------------ Validation ------------------------------ */

/** Display-safe original filename: no path parts, control or reserved characters. */
export function sanitizeFilename(name) {
  const base = String(name || '').split(/[\\/]/).pop().normalize('NFC');
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/^\.+/, '').trim();
  if (cleaned.length <= 200) return cleaned;
  const dot = cleaned.lastIndexOf('.');
  const ext = dot > 0 ? cleaned.slice(dot) : '';
  return cleaned.slice(0, 200 - ext.length) + ext;
}

const extensionOf = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');

/**
 * Checks a text file really is text: valid UTF-8, no NUL bytes and almost no
 * other control characters. Returns the decoded text or null.
 */
function decodeTextFile(buffer) {
  if (buffer.includes(0)) return null;
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
  text = text.replace(/^﻿/, '');
  // eslint-disable-next-line no-control-regex
  const controlChars = text.match(/[\u0001-\u0008\u000e-\u001a\u001c-\u001f\u007f]/g)?.length || 0;
  return controlChars > Math.max(5, text.length * 0.001) ? null : text;
}

/** PDF files start with "%PDF-" (allowing a little leading junk, as readers do). */
const looksLikePdf = (buffer) => buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'));

/**
 * Validates one uploaded file. Returns { ok: true, ... } or { ok: false, message }.
 * The client-supplied MIME type is ignored; the type comes from extension + content.
 */
function inspectFile(file) {
  const originalFilename = sanitizeFilename(file.originalname);
  const extension = extensionOf(originalFilename);
  const type = TYPES[extension];

  if (!originalFilename) return { ok: false, message: 'File name is missing.' };
  if (!type) return { ok: false, message: 'Unsupported file type. Use PDF, TXT or MD.' };
  if (file.size === 0) return { ok: false, message: 'File is empty.' };
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) return { ok: false, message: `File is larger than ${MAX_DOCUMENT_SIZE_MB} MB.` };

  if (type.kind === 'pdf') {
    if (!looksLikePdf(file.buffer)) return { ok: false, message: 'File content is not a valid PDF.' };
    return { ok: true, originalFilename, type };
  }
  const text = decodeTextFile(file.buffer);
  if (text === null) return { ok: false, message: 'File is not a UTF-8 text file.' };
  return { ok: true, originalFilename, type, text };
}

/* -------------------------------- Storage ------------------------------- */

const uploadsRoot = path.resolve(env.uploadsDir);

/** Absolute folder for a project's files, guaranteed to be inside the uploads root. */
function projectFolder(projectId) {
  if (!Number.isSafeInteger(projectId) || projectId <= 0) throw new Error('Invalid project id');
  const folder = path.resolve(uploadsRoot, `project-${projectId}`);
  if (path.dirname(folder) !== uploadsRoot) throw new Error('Unsafe upload path');
  return folder;
}

function storedFilePath(projectId, storedFilename) {
  if (!STORED_NAME_PATTERN.test(storedFilename)) throw new Error('Unsafe stored filename');
  const filePath = path.resolve(projectFolder(projectId), storedFilename);
  if (path.dirname(filePath) !== projectFolder(projectId)) throw new Error('Unsafe upload path');
  return filePath;
}

/* ------------------------------- Operations ------------------------------ */

async function requireProject(projectId) {
  const project = await findProjectById(projectId);
  if (!project) throw new ApiError(404, 'Project not found.', { code: 'PROJECT_NOT_FOUND' });
  return project;
}

/** Throws early (before reading an upload body) if the project is missing or full. */
export async function assertCanUpload(projectId) {
  await requireProject(projectId);
  const existing = await documents.countDocuments(projectId);
  if (existing >= MAX_DOCUMENTS_PER_PROJECT) {
    throw new ApiError(409, `This project already has the maximum of ${MAX_DOCUMENTS_PER_PROJECT} documents.`, {
      code: 'DOCUMENT_LIMIT_REACHED',
    });
  }
}

export async function listDocuments(projectId) {
  await requireProject(projectId);
  return documents.findDocumentsByProject(projectId);
}

/**
 * Validates, stores and extracts text from uploaded files (multer memory
 * storage). All-or-nothing: if any file is invalid, nothing is saved.
 */
export async function uploadDocuments(projectId, files) {
  await requireProject(projectId);
  if (!files?.length) {
    throw new ApiError(400, 'Choose at least one file to upload.', { code: 'NO_FILES' });
  }

  const inspected = files.map((file) => ({ file, result: inspectFile(file) }));
  const rejected = inspected.filter((i) => !i.result.ok);
  if (rejected.length) {
    throw new ApiError(400, rejected.length === 1 ? rejected[0].result.message : 'Some files were rejected.', {
      code: 'INVALID_FILES',
      errors: rejected.map((i) => ({ field: 'files', file: sanitizeFilename(i.file.originalname), message: i.result.message })),
    });
  }

  const existingNames = new Set((await documents.findDocumentsByProject(projectId)).map((d) => d.originalFilename.toLowerCase()));
  const seen = new Set();
  const duplicates = inspected.filter(({ result }) => {
    const key = result.originalFilename.toLowerCase();
    const isDuplicate = existingNames.has(key) || seen.has(key);
    seen.add(key);
    return isDuplicate;
  });
  if (duplicates.length) {
    throw new ApiError(409, 'A document with this name already exists in the project.', {
      code: 'DUPLICATE_DOCUMENT',
      errors: duplicates.map(({ result }) => ({ field: 'files', file: result.originalFilename, message: 'Already uploaded.' })),
    });
  }

  if ((await documents.countDocuments(projectId)) + files.length > MAX_DOCUMENTS_PER_PROJECT) {
    throw new ApiError(409, `A project can have at most ${MAX_DOCUMENTS_PER_PROJECT} documents.`, { code: 'DOCUMENT_LIMIT_REACHED' });
  }

  const keepFiles = storesFilesOnDisk();
  if (keepFiles) await fs.mkdir(projectFolder(projectId), { recursive: true });

  const written = [];
  try {
    const records = [];
    for (const { file, result } of inspected) {
      const storedFilename = `${randomUUID()}.${STORED_EXTENSION[result.type.mimeType]}`;
      if (keepFiles) {
        const filePath = storedFilePath(projectId, storedFilename);
        // 'wx': never overwrite; 0o600: readable by the server user only.
        await fs.writeFile(filePath, file.buffer, { flag: 'wx', mode: 0o600 });
        written.push(filePath);
      }

      const extraction = await extractText(file.buffer, result.type.kind, result.text);
      records.push({
        originalFilename: result.originalFilename,
        storedFilename,
        mimeType: result.type.mimeType,
        fileSize: file.size,
        textStatus: extraction.status,
        text: extraction.text,
        truncated: extraction.truncated,
      });
    }

    const ids = await documents.insertDocuments(projectId, records, MAX_DOCUMENTS_PER_PROJECT);
    return (await documents.findDocumentsByProject(projectId)).filter((d) => ids.includes(d.id));
  } catch (err) {
    // Roll back files written by this request.
    await Promise.all(written.map((p) => fs.rm(p, { force: true })));
    throw err;
  }
}

export async function deleteDocument(projectId, documentId) {
  await requireProject(projectId);
  const document = await documents.findDocument(projectId, documentId);
  if (!document) throw new ApiError(404, 'Document not found.', { code: 'DOCUMENT_NOT_FOUND' });

  await documents.deleteDocument(projectId, documentId);
  if (storesFilesOnDisk()) await fs.rm(storedFilePath(projectId, document.storedFilename), { force: true });
  return { id: documentId };
}

/** Extracted text of one document, shown read-only in the UI as plain text. */
export async function getDocumentText(projectId, documentId) {
  await requireProject(projectId);
  const result = await documents.findDocumentText(projectId, documentId);
  if (!result) throw new ApiError(404, 'Document not found.', { code: 'DOCUMENT_NOT_FOUND' });
  return result;
}

/** Removes a project's upload folder (called after the project row is deleted). */
export async function deleteProjectFiles(projectId) {
  if (!storesFilesOnDisk()) return; // PostgreSQL: nothing was written to disk
  await fs.rm(projectFolder(projectId), { recursive: true, force: true });
}
