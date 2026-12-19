// Shared test helpers. Each test file uses its own temporary DATA_DIR, so tests
// never touch the real database or uploads.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Creates a fresh temp data directory and points DATA_DIR at it. Call before importing the app. */
export function useTempDataDir(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `testpilot-${label}-`));
  process.env.DATA_DIR = dir;
  // Tests never use a real database server: an empty value also stops dotenv from loading
  // DATABASE_URL from server/.env. The engine is SQLite, or embedded PostgreSQL with npm run test:pg.
  process.env.DATABASE_URL = '';
  return dir;
}

/** Starts the Express app on a random port. Returns { baseUrl, close }. */
export async function startApp(app) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}/api`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** fetch wrapper returning { status, body } with parsed JSON. */
export async function api(baseUrl, method, pathname, { json, form } = {}) {
  const response = await fetch(baseUrl + pathname, {
    method,
    headers: json ? { 'Content-Type': 'application/json' } : undefined,
    body: json ? JSON.stringify(json) : form,
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

/** Builds a multipart body from [{ name, content: Buffer|string, type? }]. */
export function filesForm(files) {
  const form = new FormData();
  for (const file of files) {
    form.append('files', new Blob([file.content], { type: file.type || 'application/octet-stream' }), file.name);
  }
  return form;
}

/**
 * Generates a small, valid single-page PDF containing `text` (Helvetica),
 * with a correct cross-reference table.
 */
export function makePdf(text) {
  const escaped = text.replace(/[\\()]/g, (c) => `\\${c}`);
  const stream = `BT /F1 18 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** A public repository that is small and stable, used by network tests. */
export const PUBLIC_REPO_URL = 'https://github.com/octocat/Hello-World';
