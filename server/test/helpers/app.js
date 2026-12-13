import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pino from 'pino';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { DEFAULT_RATE_LIMITS } from '../../src/middleware/rateLimits.js';
import { REDACT_PATHS } from '../../src/logger.js';
import { createMockGoogleVerifier } from '../../src/providers/google/index.js';
import { createStorageProvider } from '../../src/providers/storage/index.js';

export const TEST_ENV = Object.freeze({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://unused-in-tests',
  JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret-0123',
  HASH_SECRET: 'test-hash-secret-test-hash-secret-test-0123',
  CORS_ORIGINS: 'http://localhost:5173',
  GOOGLE_VERIFIER: 'mock',
  HELPER_SIGNUP_OPEN: 'true',
  PUBLIC_API_URL: 'http://api.test',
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

/** Email or push provider that remembers what it "sent". */
export function createRecorder() {
  const sent = [];
  return {
    sent,
    async send(message) {
      sent.push(message);
    },
  };
}

/** Collects log lines, with the same redaction as the real logger. */
export function createLogCapture() {
  const lines = [];
  const logger = pino({ level: 'info', redact: { paths: REDACT_PATHS, censor: '[redacted]' } }, { write: (line) => lines.push(line) });
  return { logger, lines, text: () => lines.join('') };
}

export function buildTestApp({ clock = createFakeClock(), rateLimits = DEFAULT_RATE_LIMITS, env = {}, logger } = {}) {
  const uploadsDir = mkdtempSync(path.join(tmpdir(), 'antmigo-uploads-'));
  const config = loadConfig({ ...TEST_ENV, UPLOADS_DIR: uploadsDir, ...env });
  const sms = createFakeSms();
  const email = createRecorder();
  const push = createRecorder();
  const storage = createStorageProvider(config, clock);
  const app = createApp({
    config,
    logger: logger ?? pino({ level: 'silent' }),
    sms,
    googleVerifier: createMockGoogleVerifier(),
    storage,
    email,
    push,
    clock,
    rateLimits,
  });
  return { app, clock, sms, email, push, storage, config, uploadsDir };
}
