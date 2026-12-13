// Keyed hashing for OTPs and refresh tokens, constant-time comparison, and secure random values.
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * HMAC-SHA256 of `value`, namespaced by `purpose` so a hash from one feature can't be replayed in another.
 *
 * @param {string} secret
 * @param {string} purpose
 * @param {string} value
 * @returns {string} hex digest
 */
export function hmacHex(secret, purpose, value) {
  return createHmac('sha256', secret).update(`${purpose}\u0000${value}`).digest('hex');
}

/**
 * Constant-time equality for two hex digests.
 *
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 */
const HEX = /^(?:[0-9a-f]{2})+$/;

export function safeEqualHex(a, b) {
  // Buffer.from(…, 'hex') silently stops at the first non-hex character, so check the format first.
  if (typeof a !== 'string' || typeof b !== 'string' || !HEX.test(a) || !HEX.test(b)) return false;
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  if (left.length !== right.length || left.length === 0) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

/** Uniformly random numeric code with leading zeros, e.g. "042917". */
export function randomDigits(length) {
  return String(randomInt(0, 10 ** length)).padStart(length, '0');
}

/** Random URL-safe token. */
export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}
