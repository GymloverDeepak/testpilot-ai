// Multipart upload parsing for documentation files.
// Files are held in memory (max 5 x 10 MB) so they can be validated by
// content before anything touches the disk.
import multer from 'multer';
import { MAX_DOCUMENT_SIZE_BYTES, MAX_DOCUMENTS_PER_PROJECT } from '../services/document.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8', // decode non-ASCII file names correctly
  limits: {
    fileSize: MAX_DOCUMENT_SIZE_BYTES,
    files: MAX_DOCUMENTS_PER_PROJECT,
    fields: 0, // files only
    parts: MAX_DOCUMENTS_PER_PROJECT + 1,
    fieldNameSize: 50,
    headerPairs: 50,
  },
});

/** Accepts up to 5 files in the "files" field. */
export const uploadDocumentFiles = upload.array('files', MAX_DOCUMENTS_PER_PROJECT);
