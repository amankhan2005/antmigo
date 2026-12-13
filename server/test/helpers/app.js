import pino from 'pino';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { DEFAULT_RATE_LIMITS } from '../../src/middleware/rateLimits.js';
import { createMockGoogleVerifier } from '../../src/providers/google/index.js';

export const TEST_ENV = Object.freeze({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://unused-in-tests',
  JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret-0123',
  HASH_SECRET: 'test-hash-secret-test-hash-secret-test-0123',
  CORS_ORIGINS: 'http://localhost:5173',
  GOOGLE_VERIFIER: 'mock',
});

/** 2026-12-14 09:00 IST. */
export const START_TIME = '2026-12-14T03:30:00.000Z';

export function createFakeClock(start = START_TIME) {
  let ms = new Date(start).getTime();
  return {
    now: () => new Date(ms),
    advance(seconds) {
      ms += seconds * 1000;
    },
    set(iso) {
      ms = new Date(iso).getTime();
    },
  };
}

/** SMS provider that remembers what it "sent". */
export function createFakeSms() {
  const sent = [];
  return {
    sent,
    async sendLoginOtp(phone, code) {
      sent.push({ phone, code });
    },
    lastCode(phone) {
      return sent.findLast((message) => message.phone === phone)?.code;
    },
  };
}

export function buildTestApp({ clock = createFakeClock(), rateLimits = DEFAULT_RATE_LIMITS, env = {} } = {}) {
  const config = loadConfig({ ...TEST_ENV, ...env });
  const sms = createFakeSms();
  const app = createApp({
    config,
    logger: pino({ level: 'silent' }),
    sms,
    googleVerifier: createMockGoogleVerifier(),
    clock,
    rateLimits,
  });
  return { app, clock, sms, config };
}
