// Error with an HTTP status code, for use with next(err) or `throw` in controllers.
// Its message is shown to the client, so it must never contain secrets or file paths.
export default class ApiError extends Error {
  /**
   * @param {number} statusCode HTTP status code
   * @param {string} message    Safe, user-facing message
   * @param {object} [extra]
   * @param {Array<{field: string, message: string}>} [extra.errors] Field-level validation errors
   * @param {string} [extra.code] Stable machine-readable error code, e.g. 'GITHUB_RATE_LIMITED'
   */
  constructor(statusCode, message, { errors, code } = {}) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    if (errors) this.errors = errors;
    if (code) this.code = code;
  }
}
