// Centralized error handler. Every error passed to next(err) or thrown in a
// route ends up here and is returned in one consistent JSON shape:
//   { success: false, message, code?, errors? }
// Internal details (stack traces, file paths, SQL errors) are logged on the
// server only and never sent to the client.
import multer from 'multer';
import ApiError from '../utils/ApiError.js';
import { MAX_DOCUMENT_SIZE_MB, MAX_DOCUMENTS_PER_PROJECT } from '../services/document.service.js';

const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: [413, `Each file must be ${MAX_DOCUMENT_SIZE_MB} MB or smaller.`],
  LIMIT_FILE_COUNT: [400, `You can upload at most ${MAX_DOCUMENTS_PER_PROJECT} files at once.`],
  LIMIT_UNEXPECTED_FILE: [400, 'Unexpected upload field. Send files in the "files" field.'],
  LIMIT_PART_COUNT: [400, 'Too many parts in the upload request.'],
  LIMIT_FIELD_COUNT: [400, 'Upload requests may only contain files.'],
};

/** Converts known library errors into ApiErrors; returns null for unknown errors. */
function toApiError(err) {
  if (err instanceof ApiError) return err;

  if (err instanceof multer.MulterError) {
    const [status, message] = MULTER_MESSAGES[err.code] || [400, 'Invalid upload request.'];
    return new ApiError(status, message, { code: err.code });
  }
  // Malformed JSON body from express.json().
  if (err.type === 'entity.parse.failed') return new ApiError(400, 'Request body is not valid JSON.');
  if (err.type === 'entity.too.large') return new ApiError(413, 'Request body is too large.');
  // Malformed multipart body from busboy.
  if (/^(Malformed part header|Unexpected end of form|Multipart: Boundary not found)/.test(err.message || '')) {
    return new ApiError(400, 'Upload request is malformed.');
  }
  return null;
}

// Express identifies error handlers by their 4 arguments, so `next` must stay.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const apiError = toApiError(err);
  const statusCode = apiError?.statusCode || 500;

  if (!apiError) {
    // Unexpected error: log the full details server-side only.
    console.error(`[${req.method} ${req.originalUrl}]`, err);
  }

  res.status(statusCode).json({
    success: false,
    // ApiError messages are written to be user-safe; anything else is hidden.
    message: apiError ? apiError.message : 'Internal server error',
    ...(apiError?.code && { code: apiError.code }),
    ...(apiError?.errors && { errors: apiError.errors }),
  });
};

export default errorHandler;
