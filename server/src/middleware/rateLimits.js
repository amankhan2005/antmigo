// Per-IP request limits. Per-phone OTP limits live in the OTP service, in the database.
import { rateLimit } from 'express-rate-limit';
import { tooManyRequests } from '../lib/errors.js';

const MINUTE = 60 * 1000;

/** @typedef {{ windowMs: number, limit: number }} LimitRule */

/** @type {Record<'api' | 'otpSend' | 'login' | 'refresh', LimitRule>} */
export const DEFAULT_RATE_LIMITS = Object.freeze({
  api: { windowMs: 15 * MINUTE, limit: 600 },
  otpSend: { windowMs: 60 * MINUTE, limit: 20 },
  login: { windowMs: 15 * MINUTE, limit: 30 },
  refresh: { windowMs: 15 * MINUTE, limit: 60 },
});

/**
 * @param {LimitRule} rule
 * @param {string} code
 */
export function createLimiter({ windowMs, limit }, code) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next, options) =>
      next(tooManyRequests(code, 'Too many requests. Please try again later.', Math.ceil(options.windowMs / 1000))),
  });
}
