import { describe, expect, it } from 'vitest';
import { istDayNumber, secondsUntilIstMidnight } from '../../src/lib/clock.js';
import { hmacHex, randomDigits, randomToken, safeEqualHex } from '../../src/lib/hash.js';
import { loadConfig } from '../../src/config.js';
import { TEST_ENV } from '../helpers/app.js';

describe('hash helpers', () => {
  it('namespaces hashes by purpose and secret', () => {
    const a = hmacHex('s'.repeat(32), 'login-otp', '123456');
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(hmacHex('s'.repeat(32), 'refresh-token', '123456')).not.toBe(a);
    expect(hmacHex('t'.repeat(32), 'login-otp', '123456')).not.toBe(a);
  });

  it('compares digests safely', () => {
    const a = hmacHex('s'.repeat(32), 'x', 'y');
    expect(safeEqualHex(a, a)).toBe(true);
    expect(safeEqualHex(a, hmacHex('s'.repeat(32), 'x', 'z'))).toBe(false);
    expect(safeEqualHex(a, 'abcd')).toBe(false);
    expect(safeEqualHex(a, null)).toBe(false);
    expect(safeEqualHex('', '')).toBe(false);
    expect(safeEqualHex(`${a}x`, a)).toBe(false);
    expect(safeEqualHex(`${a}0`, a)).toBe(false);
    expect(safeEqualHex(a.toUpperCase(), a)).toBe(false);
  });

  it('makes random codes and tokens of the right shape', () => {
    for (let i = 0; i < 50; i += 1) expect(randomDigits(6)).toMatch(/^\d{6}$/);
    expect(randomDigits(4)).toMatch(/^\d{4}$/);
    expect(randomToken(32)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe('India time helpers', () => {
  it('changes day at midnight IST (18:30 UTC)', () => {
    const before = istDayNumber(new Date('2026-12-14T18:29:59Z'));
    const after = istDayNumber(new Date('2026-12-14T18:30:00Z'));
    expect(after - before).toBe(1);
    expect(secondsUntilIstMidnight(new Date('2026-12-14T18:29:59Z'))).toBe(1);
    expect(secondsUntilIstMidnight(new Date('2026-12-14T18:30:00Z'))).toBe(24 * 3600);
  });
});

describe('config', () => {
  it('loads the test environment', () => {
    expect(loadConfig(TEST_ENV)).toMatchObject({ env: 'test', port: 4000, corsOrigins: ['http://localhost:5173'] });
  });

  it('refuses short secrets', () => {
    expect(() => loadConfig({ ...TEST_ENV, HASH_SECRET: 'short' })).toThrow(/HASH_SECRET/);
  });

  it('refuses dev-only providers in production', () => {
    const run = () => loadConfig({ ...TEST_ENV, NODE_ENV: 'production', SMS_PROVIDER: 'console', GOOGLE_VERIFIER: 'mock' });
    expect(run).toThrow(/SMS_PROVIDER/);
    expect(run).toThrow(/GOOGLE_VERIFIER/);
  });

  it('keeps helper sign-up closed unless turned on', () => {
    const env = { ...TEST_ENV };
    delete env.HELPER_SIGNUP_OPEN;
    expect(loadConfig(env).helperSignupOpen).toBe(false);
    expect(loadConfig({ ...env, HELPER_SIGNUP_OPEN: 'true' }).helperSignupOpen).toBe(true);
    expect(() => loadConfig({ ...env, HELPER_SIGNUP_OPEN: 'yes' })).toThrow(/HELPER_SIGNUP_OPEN/);
  });

  it('reads ALLOWED_ID_TYPES and refuses unknown or empty lists', () => {
    expect(loadConfig(TEST_ENV).allowedIdTypes).toEqual(['masked_aadhaar', 'voter_id', 'driving_licence']);
    expect(loadConfig({ ...TEST_ENV, ALLOWED_ID_TYPES: 'voter_id' }).allowedIdTypes).toEqual(['voter_id']);
    expect(() => loadConfig({ ...TEST_ENV, ALLOWED_ID_TYPES: 'voter_id,passport' })).toThrow(/ALLOWED_ID_TYPES/);
    expect(() => loadConfig({ ...TEST_ENV, ALLOWED_ID_TYPES: ' ' })).toThrow(/ALLOWED_ID_TYPES/);
  });

  it('defaults rejected-document retention to 30 days', () => {
    expect(loadConfig(TEST_ENV).rejectedDocsRetentionDays).toBe(30);
    expect(() => loadConfig({ ...TEST_ENV, REJECTED_DOCS_RETENTION_DAYS: '0' })).toThrow(/REJECTED_DOCS_RETENTION_DAYS/);
  });

  it('refuses local storage, console email and console push in production', () => {
    const run = () => loadConfig({ ...TEST_ENV, NODE_ENV: 'production', PUBLIC_API_URL: 'http://api.example' });
    for (const name of ['STORAGE_PROVIDER', 'EMAIL_PROVIDER', 'PUSH_PROVIDER', 'PUBLIC_API_URL']) expect(run).toThrow(new RegExp(name));
  });

  it('requires Google client IDs for real Google verification', () => {
    expect(() => loadConfig({ ...TEST_ENV, GOOGLE_VERIFIER: 'google' })).toThrow(/GOOGLE_CLIENT_IDS/);
  });
});
