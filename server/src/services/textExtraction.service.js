// Extracts plain text from uploaded documentation for a later AI analysis
// phase. Text is size-limited; malformed documents yield status 'failed'
// instead of an error, so the upload itself still succeeds.
import { getDocumentProxy } from 'unpdf';

export const MAX_EXTRACTED_CHARS = 200_000;
const MAX_PDF_PAGES = 300;
const PDF_TIMEOUT_MS = 30_000;

/** Normalizes whitespace and enforces the size limit. */
function finalize(rawText) {
  const text = rawText
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return { status: 'empty', text: '', truncated: false };
  if (text.length > MAX_EXTRACTED_CHARS) {
    return { status: 'truncated', text: text.slice(0, MAX_EXTRACTED_CHARS), truncated: true };
  }
  return { status: 'completed', text, truncated: false };
}

async function extractPdfText(buffer) {
  // Hardened pdf.js options: no eval (font code), no font loading, silent logs.
  const pdf = await getDocumentProxy(new Uint8Array(buffer), {
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const pages = [];
    let length = 0;
    const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES);
    for (let pageNumber = 1; pageNumber <= pageCount && length <= MAX_EXTRACTED_CHARS; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('');
      pages.push(pageText);
      length += pageText.length;
      page.cleanup();
    }
    const result = finalize(pages.join('\n\n'));
    if (pdf.numPages > MAX_PDF_PAGES && result.status === 'completed') result.status = 'truncated';
    return result;
  } finally {
    // pdf.js 6: resources are released through the loading task.
    await pdf.loadingTask?.destroy?.().catch(() => {});
  }
}

/**
 * @param {Buffer} buffer  file contents (already validated)
 * @param {'pdf'|'text'} kind
 * @param {string} [decodedText] for text files, the already-decoded UTF-8 text
 * @returns {Promise<{status: 'completed'|'truncated'|'empty'|'failed', text: string, truncated: boolean}>}
 */
export async function extractText(buffer, kind, decodedText) {
  if (kind === 'text') return finalize(decodedText ?? buffer.toString('utf8'));

  let timer;
  try {
    return await Promise.race([
      extractPdfText(buffer),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('PDF text extraction timed out')), PDF_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // Encrypted, corrupt or unsupported PDFs: keep the file, record the failure.
    return { status: 'failed', text: '', truncated: false };
  } finally {
    clearTimeout(timer);
  }
}
