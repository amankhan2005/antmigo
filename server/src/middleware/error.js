import { AppError } from '../lib/errors.js';

export function notFoundHandler(_req, _res, next) {
  next(new AppError(404, 'NOT_FOUND', 'Not found'));
}

/**
 * Turns every error into `{ error: { code, message, details? } }`. Never sends stack traces in production.
 *
 * @param {{ isProduction: boolean }} options
 */
export function errorHandler({ isProduction }) {
  return (err, req, res, _next) => {
    if (err instanceof AppError) {
      if (err.retryAfterSeconds) res.set('Retry-After', String(err.retryAfterSeconds));
      return res.status(err.status).json({
        error: { code: err.code, message: err.message, ...(err.details !== undefined && { details: err.details }) },
      });
    }

    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' } });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } });
    }

    (req.log ?? console).error({ err }, 'Unhandled error');
    res.status(500).json({
      error: {
        code: 'INTERNAL',
        message: 'Something went wrong',
        ...(!isProduction && { debug: { message: err?.message, stack: err?.stack } }),
      },
    });
  };
}
