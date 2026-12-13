// Structured JSON logs. Secrets (OTPs, tokens, Aadhaar data) are redacted if they ever reach a log call.
import pino from 'pino';

export const REDACT_PATHS = [
  'code',
  'otp',
  'idToken',
  'accessToken',
  'refreshToken',
  'phoneVerifyToken',
  'aadhaarNumber',
  '*.code',
  '*.otp',
  '*.idToken',
  '*.accessToken',
  '*.refreshToken',
  '*.phoneVerifyToken',
  '*.aadhaarNumber',
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

/**
 * @param {{ logLevel: string }} config
 */
export function createLogger({ logLevel }) {
  return pino({
    level: logLevel,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  });
}

/**
 * The URL as it may appear in logs: signed file tokens are replaced and query strings dropped,
 * because both can carry credentials.
 *
 * @param {string | undefined} url
 */
export function redactUrl(url) {
  if (!url) return url;
  const path = url.split(/[?#]/, 1)[0];
  return path.replace(/^\/files\/[^/]+/, '/files/[redacted]');
}
