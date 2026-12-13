// Errors that map to an HTTP response. Anything else becomes a generic 500.

export class AppError extends Error {
  /**
   * @param {number} status
   * @param {string} code  Stable machine-readable code the apps can switch on.
   * @param {string} message  Safe to show to the user.
   * @param {{ details?: unknown, retryAfterSeconds?: number }} [extra]
   */
  constructor(status, code, message, { details, retryAfterSeconds } = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export const badRequest = (code, message, extra) => new AppError(400, code, message, extra);
export const unauthorized = (code = 'UNAUTHORIZED', message = 'Please sign in again') => new AppError(401, code, message);
export const forbidden = (code = 'FORBIDDEN', message = 'You do not have access to this') => new AppError(403, code, message);
export const notFound = (code = 'NOT_FOUND', message = 'Not found') => new AppError(404, code, message);
export const conflict = (code, message) => new AppError(409, code, message);
export const tooManyRequests = (code, message, retryAfterSeconds) =>
  new AppError(429, code, message, { retryAfterSeconds });
