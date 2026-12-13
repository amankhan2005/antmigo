import { badRequest } from '../lib/errors.js';

/**
 * Replace req.body with the zod-parsed value, or respond 400 with the problems.
 *
 * @param {import('zod').ZodType} schema
 */
export function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
      return next(badRequest('VALIDATION_ERROR', 'Some fields are missing or invalid', { details }));
    }
    req.body = result.data;
    next();
  };
}
