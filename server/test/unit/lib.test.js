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

  it('requires Google client IDs for real Google verification', () => {
    expect(() => loadConfig({ ...TEST_ENV, GOOGLE_VERIFIER: 'google' })).toThrow(/GOOGLE_CLIENT_IDS/);
  });
});
