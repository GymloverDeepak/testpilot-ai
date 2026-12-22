// Documentation uploads: validation by content (not just extension), safe
// random storage names inside a per-project folder, and text extraction.
// Files are never served back or executed, and file paths never leave the server.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import * as documents from '../db/documentRepository.js';
import { findProjectById } from '../db/projectRepository.js';
import { extractText } from './textExtraction.service.js';
import { DOCX_MIME_TYPE, readDocx } from './docx.service.js';

export const MAX_DOCUMENT_SIZE_MB = 10;
export const MAX_DOCUMENT_SIZE_BYTES = MAX_DOCUMENT_SIZE_MB * 1024 * 1024;
export const MAX_DOCUMENTS_PER_PROJECT = 5;
export const SUPPORTED_FORMATS_TEXT = 'PDF, DOCX, TXT or MD';

const TYPES = {
  pdf: { mimeType: 'application/pdf', kind: 'pdf' },
  docx: { mimeType: DOCX_MIME_TYPE, kind: 'docx' },
  txt: { mimeType: 'text/plain', kind: 'text' },
  md: { mimeType: 'text/markdown', kind: 'text' },
  markdown: { mimeType: 'text/markdown', kind: 'text' },
};
const STORED_EXTENSION = { 'application/pdf': 'pdf', [DOCX_MIME_TYPE]: 'docx', 'text/plain': 'txt', 'text/markdown': 'md' };
const STORED_NAME_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|docx|txt|md)$/;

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
 * Checks a text file really is text and decodes it. Accepts UTF-8 (with or
 * without BOM), UTF-16 with a BOM (Notepad "Unicode") and, for files that are
 * not valid UTF-8, Windows-1252 ("ANSI"). Rejects NUL bytes (binary data) and
 * more than a few other control characters. Returns the decoded text or null.
 */
function decodeTextFile(buffer) {
  let text;
  const utf16 = buffer[0] === 0xff && buffer[1] === 0xfe ? 'utf-16le' : buffer[0] === 0xfe && buffer[1] === 0xff ? 'utf-16be' : null;
  if (utf16) {
    try {
      text = new TextDecoder(utf16, { fatal: true }).decode(buffer);
    } catch {
      return null;
    }
    if (text.includes('\u0000')) return null;
  } else {
    if (buffer.includes(0)) return null;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      text = new TextDecoder('windows-1252').decode(buffer);
    }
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
  if (!type) return { ok: false, message: `Unsupported file type. Use ${SUPPORTED_FORMATS_TEXT}.` };
  if (file.size === 0) return { ok: false, message: 'File is empty.' };
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) return { ok: false, message: `File is larger than ${MAX_DOCUMENT_SIZE_MB} MB.` };

  if (type.kind === 'pdf') {
    if (!looksLikePdf(file.buffer)) return { ok: false, message: 'File content is not a valid PDF.' };
    return { ok: true, originalFilename, type };
  }
  if (type.kind === 'docx') {
    // Content check and text extraction in one step: a renamed non-Word file fails here.
    const docx = readDocx(file.buffer);
    if (!docx.ok) return { ok: false, message: docx.message };
    return { ok: true, originalFilename, type, text: docx.text };
  }
  const text = decodeTextFile(file.buffer);
  if (text === null) return { ok: false, message: 'File is not a readable text file (use UTF-8, UTF-16 or Windows-1252 text).' };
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

function requireProject(projectId) {
  const project = findProjectById(projectId);
  if (!project) throw new ApiError(404, 'Project not found.', { code: 'PROJECT_NOT_FOUND' });
  return project;
}

/** Throws early (before reading an upload body) if the project is missing or full. */
export function assertCanUpload(projectId) {
  requireProject(projectId);
  const existing = documents.countDocuments(projectId);
  if (existing >= MAX_DOCUMENTS_PER_PROJECT) {
    throw new ApiError(409, `This project already has the maximum of ${MAX_DOCUMENTS_PER_PROJECT} documents.`, {
      code: 'DOCUMENT_LIMIT_REACHED',
    });
  }
}

export function listDocuments(projectId) {
  requireProject(projectId);
  return documents.findDocumentsByProject(projectId);
}

/**
 * Validates, stores and extracts text from uploaded files (multer memory
 * storage). All-or-nothing: if any file is invalid, nothing is saved.
 */
export async function uploadDocuments(projectId, files) {
  requireProject(projectId);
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

  const existingNames = new Set(documents.findDocumentsByProject(projectId).map((d) => d.originalFilename.toLowerCase()));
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

  if (documents.countDocuments(projectId) + files.length > MAX_DOCUMENTS_PER_PROJECT) {
    throw new ApiError(409, `A project can have at most ${MAX_DOCUMENTS_PER_PROJECT} documents.`, { code: 'DOCUMENT_LIMIT_REACHED' });
  }

  const folder = projectFolder(projectId);
  await fs.mkdir(folder, { recursive: true });

  const written = [];
  try {
    const records = [];
    for (const { file, result } of inspected) {
      const storedFilename = `${randomUUID()}.${STORED_EXTENSION[result.type.mimeType]}`;
      const filePath = storedFilePath(projectId, storedFilename);
      // 'wx': never overwrite; 0o600: readable by the server user only.
      await fs.writeFile(filePath, file.buffer, { flag: 'wx', mode: 0o600 });
      written.push(filePath);

      // DOCX text was already read during validation; it is stored like text files.
      const extraction = await extractText(file.buffer, result.type.kind === 'pdf' ? 'pdf' : 'text', result.text);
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

    const ids = documents.insertDocuments(projectId, records, MAX_DOCUMENTS_PER_PROJECT);
    return documents.findDocumentsByProject(projectId).filter((d) => ids.includes(d.id));
  } catch (err) {
    // Roll back files written by this request.
    await Promise.all(written.map((p) => fs.rm(p, { force: true })));
    throw err;
  }
}

export async function deleteDocument(projectId, documentId) {
  requireProject(projectId);
  const document = documents.findDocument(projectId, documentId);
  if (!document) throw new ApiError(404, 'Document not found.', { code: 'DOCUMENT_NOT_FOUND' });

  documents.deleteDocument(projectId, documentId);
  await fs.rm(storedFilePath(projectId, document.storedFilename), { force: true });
  return { id: documentId };
}

/** Extracted text of one document, shown read-only in the UI as plain text. */
export function getDocumentText(projectId, documentId) {
  requireProject(projectId);
  const result = documents.findDocumentText(projectId, documentId);
  if (!result) throw new ApiError(404, 'Document not found.', { code: 'DOCUMENT_NOT_FOUND' });
  return result;
}

/** Removes a project's upload folder (called after the project row is deleted). */
export async function deleteProjectFiles(projectId) {
  await fs.rm(projectFolder(projectId), { recursive: true, force: true });
}
