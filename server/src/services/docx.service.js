// Reads the text of a Word .docx document without any third-party parser.
// A .docx file is a ZIP archive; only its main document part is decompressed,
// with hard limits so a malicious archive (zip bomb) cannot exhaust memory.
// Nothing in the document is executed: macros, links and embedded objects are ignored.
import zlib from 'node:zlib';

const MAX_ENTRIES = 2000;
const MAX_PART_BYTES = 50 * 1024 * 1024; // decompressed main document
const MAX_SMALL_PART_BYTES = 1024 * 1024; // [Content_Types].xml, _rels/.rels

const ZIP_LOCAL = 0x04034b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_END = 0x06054b50;
// Compound File (OLE) signature: password-protected .docx files and old .doc files.
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

const DOCX_MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const DOCM_MAIN = 'application/vnd.ms-word.document.macroEnabled.main+xml';

export const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const DOCX_MESSAGES = {
  notDocx: 'File content is not a valid DOCX (Word) document.',
  corrupt: 'The Word document is damaged and cannot be read.',
  encrypted: 'The Word document is password-protected. Remove the password in Word and upload it again.',
  legacyDoc: 'This is an older Word (.doc) file renamed to .docx. Open it in Word and save it as .docx.',
  macro: 'Macro-enabled Word documents (.docm) are not accepted. Save it as a regular .docx document.',
  tooLarge: 'The Word document is too large when uncompressed.',
  empty: 'The Word document contains no readable text.',
};

class DocxError extends Error {}
const fail = (key) => {
  throw new DocxError(DOCX_MESSAGES[key]);
};

/** Reads the ZIP central directory: Map of entry name -> { method, flags, compressedSize, size, offset }. */
function readZipDirectory(buf) {
  if (buf.length < 22 || buf.readUInt32LE(0) !== ZIP_LOCAL) fail('notDocx');
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === ZIP_END) {
      end = i;
      break;
    }
  }
  if (end < 0) fail('corrupt');
  const count = buf.readUInt16LE(end + 10);
  const dirSize = buf.readUInt32LE(end + 12);
  let pos = buf.readUInt32LE(end + 16);
  if (count > MAX_ENTRIES) fail('corrupt');
  if (pos + dirSize > end) fail('corrupt');

  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== ZIP_CENTRAL) fail('corrupt');
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const size = buf.readUInt32LE(pos + 24);
    const nameLength = buf.readUInt16LE(pos + 28);
    const extraLength = buf.readUInt16LE(pos + 30);
    const commentLength = buf.readUInt16LE(pos + 32);
    const offset = buf.readUInt32LE(pos + 42);
    if (pos + 46 + nameLength > buf.length) fail('corrupt');
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLength);
    entries.set(name, { flags, method, compressedSize, size, offset });
    pos += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Decompresses one entry with a hard output limit. Returns a Buffer. */
function readEntry(buf, entry, limit) {
  if (entry.flags & 0x1) fail('encrypted'); // ZIP-level encryption
  if (entry.size > limit) fail('tooLarge');
  const { offset } = entry;
  if (offset + 30 > buf.length || buf.readUInt32LE(offset) !== ZIP_LOCAL) fail('corrupt');
  const start = offset + 30 + buf.readUInt16LE(offset + 26) + buf.readUInt16LE(offset + 28);
  const stop = start + entry.compressedSize;
  if (stop > buf.length) fail('corrupt');
  const data = buf.subarray(start, stop);
  if (entry.method === 0) return data;
  if (entry.method !== 8) fail('corrupt');
  try {
    return zlib.inflateRawSync(data, { maxOutputLength: limit });
  } catch (err) {
    if (err?.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError) fail('tooLarge');
    fail('corrupt');
  }
  return null; // unreachable
}

const decodeEntities = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e) => {
    const lower = e.toLowerCase();
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'amp') return '&';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    const code = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

/**
 * Converts WordprocessingML to plain text: paragraphs become lines, table cells are
 * separated by tabs and rows by line breaks. Deleted (tracked) text, field codes and
 * paragraph properties (tab stop definitions) are skipped.
 */
export function wordXmlToText(xml) {
  // Each open table cell collects its own text; a cell's paragraphs are joined with spaces.
  const stack = [[]];
  const top = () => stack[stack.length - 1];
  const out = { push: (s) => top().push(s) };
  let inText = false;
  let pPrDepth = 0;
  const token = /<(\/?)([A-Za-z0-9_]+:[A-Za-z0-9_]+|[A-Za-z0-9_]+)\b[^>]*?(\/?)>|([^<]+)/g;
  let m;
  while ((m = token.exec(xml))) {
    if (m[4] !== undefined) {
      if (inText) out.push(decodeEntities(m[4]));
      continue;
    }
    const closing = m[1] === '/';
    const selfClosing = m[3] === '/';
    const tag = m[2];
    if (tag === 'w:pPr') {
      if (!selfClosing) pPrDepth += closing ? -1 : 1;
      continue;
    }
    if (pPrDepth > 0) continue;
    switch (tag) {
      case 'w:t':
        inText = !closing && !selfClosing;
        break;
      case 'w:tab':
        if (!closing) out.push('\t');
        break;
      case 'w:br':
      case 'w:cr':
        if (!closing) out.push('\n');
        break;
      case 'w:noBreakHyphen':
        out.push('-');
        break;
      case 'w:p':
        if (closing || selfClosing) out.push('\n');
        break;
      case 'w:tc':
        if (selfClosing) {
          out.push('\t');
        } else if (!closing) {
          stack.push([]);
        } else if (stack.length > 1) {
          const cell = stack.pop().join('').split('\n').map((s) => s.trim()).filter(Boolean).join(' ');
          out.push(`${cell}\t`);
        }
        break;
      case 'w:tr':
        if (closing) out.push('\n');
        break;
      default:
        break;
    }
  }
  while (stack.length > 1) {
    const cell = stack.pop().join('');
    top().push(cell);
  }
  return stack[0]
    .join('')
    .replace(/\t+\n/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .trim();
}

/** Main document part named in _rels/.rels (normally word/document.xml). */
function mainPartName(buf, entries) {
  const rels = entries.get('_rels/.rels');
  if (rels) {
    const xml = readEntry(buf, rels, MAX_SMALL_PART_BYTES).toString('utf8');
    for (const rel of xml.match(/<Relationship\b[^>]*>/g) || []) {
      if (/Type="[^"]*\/officeDocument"/.test(rel)) {
        const target = rel.match(/Target="([^"]+)"/)?.[1];
        if (target) return target.replace(/^\//, '');
      }
    }
  }
  return 'word/document.xml';
}

/**
 * Validates a .docx file by its content and extracts its text.
 * @returns {{ ok: true, text: string } | { ok: false, message: string }}
 */
export function readDocx(buffer) {
  try {
    if (buffer.length >= 8 && buffer.subarray(0, 8).equals(OLE_SIGNATURE)) {
      // Encrypted Office documents are OLE containers with an "EncryptedPackage" stream.
      const encrypted = buffer.includes(Buffer.from('EncryptedPackage', 'utf16le'));
      fail(encrypted ? 'encrypted' : 'legacyDoc');
    }
    const entries = readZipDirectory(buffer);
    const contentTypes = entries.get('[Content_Types].xml');
    if (!contentTypes) fail('notDocx');
    const types = readEntry(buffer, contentTypes, MAX_SMALL_PART_BYTES).toString('utf8');
    if (types.includes(DOCM_MAIN)) fail('macro');
    if (!types.includes(DOCX_MAIN)) fail('notDocx');

    const main = entries.get(mainPartName(buffer, entries));
    if (!main) fail('corrupt');
    const text = wordXmlToText(readEntry(buffer, main, MAX_PART_BYTES).toString('utf8'));
    if (!text) fail('empty');
    return { ok: true, text };
  } catch (err) {
    if (err instanceof DocxError) return { ok: false, message: err.message };
    return { ok: false, message: DOCX_MESSAGES.corrupt };
  }
}
