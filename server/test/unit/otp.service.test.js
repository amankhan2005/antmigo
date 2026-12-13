import { beforeEach, describe, expect, it } from 'vitest';
import { OtpRequest } from '../../src/models/OtpRequest.js';
import { createOtpService } from '../../src/modules/auth/otp.service.js';
import { createFakeClock, createFakeSms, TEST_ENV } from '../helpers/app.js';
import { useTestDb } from '../helpers/db.js';

useTestDb();

const PHONE = '+919876543210';
let clock;
let sms;
let otp;

beforeEach(() => {
  clock = createFakeClock();
  sms = createFakeSms();
  otp = createOtpService({ hashSecret: TEST_ENV.HASH_SECRET, clock, sms });
});

const sendAndGetCode = async () => {
  await otp.send(PHONE);
  return sms.lastCode(PHONE);
};
const wrongCodeFor = (code) => (code === '000000' ? '111111' : '000000');

describe('login OTP', () => {
  it('sends a 6-digit code, stores only its hash, and accepts it once', async () => {
    const code = await sendAndGetCode();
    expect(code).toMatch(/^\d{6}$/);

    const doc = await OtpRequest.findOne({ phone: PHONE }).lean();
    expect(doc.otpHash).toMatch(/^[a-f0-9]{64}$/);
    expect(doc.otpHash).not.toContain(code);

    await expect(otp.verify(PHONE, code)).resolves.toBeUndefined();
    await expect(otp.verify(PHONE, code)).rejects.toMatchObject({ code: 'OTP_NOT_REQUESTED' });
  });

  it('expires after 5 minutes', async () => {
    const code = await sendAndGetCode();
    clock.advance(5 * 60);
    await expect(otp.verify(PHONE, code)).rejects.toMatchObject({ code: 'OTP_EXPIRED', status: 400 });
  });

  it('works until just before 5 minutes', async () => {
    const code = await sendAndGetCode();
    clock.advance(5 * 60 - 1);
    await expect(otp.verify(PHONE, code)).resolves.toBeUndefined();
  });

  it('rejects a verify when no code was requested', async () => {
    await expect(otp.verify(PHONE, '123456')).rejects.toMatchObject({ code: 'OTP_NOT_REQUESTED' });
  });
});

describe('resend and SMS limits', () => {
  it('allows a resend only after 30 seconds, and the new code replaces the old one', async () => {
    const first = await sendAndGetCode();
    clock.advance(29);
    await expect(otp.send(PHONE)).rejects.toMatchObject({ code: 'OTP_RESEND_TOO_SOON', status: 429, retryAfterSeconds: 1 });

    clock.advance(1);
    const second = await sendAndGetCode();
    if (second !== first) {
      await expect(otp.verify(PHONE, first)).rejects.toMatchObject({ code: 'OTP_INVALID' });
    }
    await expect(otp.verify(PHONE, second)).resolves.toBeUndefined();
  });

  it('allows at most 5 SMS per number per hour', async () => {
    for (let i = 0; i < 5; i += 1) {
      await otp.send(PHONE);
      clock.advance(30);
    }
    // 2.5 minutes after the first send
    await expect(otp.send(PHONE)).rejects.toMatchObject({ code: 'OTP_HOURLY_LIMIT', retryAfterSeconds: 3600 - 150 });

    clock.advance(3600 - 150);
    await expect(otp.send(PHONE)).resolves.toBeDefined();
    expect(sms.sent).toHaveLength(6);
  });

  it('allows at most 10 SMS per number per day, resetting at midnight IST', async () => {
    clock.set('2026-12-14T02:30:00.000Z'); // 08:00 IST
    for (let hour = 0; hour < 2; hour += 1) {
      for (let i = 0; i < 5; i += 1) {
        await otp.send(PHONE);
        clock.advance(30);
      }
      clock.advance(3600);
    }
    expect(sms.sent).toHaveLength(10);

    const error = await otp.send(PHONE).catch((err) => err);
    expect(error).toMatchObject({ code: 'OTP_DAILY_LIMIT', status: 429 });
    expect(error.retryAfterSeconds).toBeGreaterThan(0);

    clock.set('2026-12-14T18:29:59.000Z'); // 23:59:59 IST
    await expect(otp.send(PHONE)).rejects.toMatchObject({ code: 'OTP_DAILY_LIMIT', retryAfterSeconds: 1 });

    clock.set('2026-12-14T18:30:00.000Z'); // midnight IST
    await expect(otp.send(PHONE)).resolves.toBeDefined();
  });

  it('counts limits per phone number', async () => {
    for (let i = 0; i < 5; i += 1) {
      await otp.send(PHONE);
      clock.advance(30);
    }
    await expect(otp.send('+919999999999')).resolves.toBeDefined();
  });

  it('lets only one of two simultaneous sends through', async () => {
    const results = await Promise.allSettled([otp.send(PHONE), otp.send(PHONE)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected').reason).toMatchObject({ code: 'OTP_RESEND_TOO_SOON' });
    expect(sms.sent).toHaveLength(1);
  });
});

describe('wrong attempts', () => {
  it('locks the number for 1 minute after 3 wrong codes and voids the code', async () => {
    const code = await sendAndGetCode();
    const wrong = wrongCodeFor(code);

    await expect(otp.verify(PHONE, wrong)).rejects.toMatchObject({ code: 'OTP_INVALID', details: { attemptsLeft: 2 } });
    await expect(otp.verify(PHONE, wrong)).rejects.toMatchObject({ code: 'OTP_INVALID', details: { attemptsLeft: 1 } });
    await expect(otp.verify(PHONE, wrong)).rejects.toMatchObject({ code: 'OTP_LOCKED', status: 429, retryAfterSeconds: 60 });

    // Locked: even the right code and a new send are refused.
    await expect(otp.verify(PHONE, code)).rejects.toMatchObject({ code: 'OTP_LOCKED' });
    await expect(otp.send(PHONE)).rejects.toMatchObject({ code: 'OTP_LOCKED' });

    clock.advance(60);
    await expect(otp.verify(PHONE, code)).rejects.toMatchObject({ code: 'OTP_NOT_REQUESTED' });
    const fresh = await sendAndGetCode();
    await expect(otp.verify(PHONE, fresh)).resolves.toBeUndefined();
  });

  it('never allows more than 3 guesses, even in parallel', async () => {
    const code = await sendAndGetCode();
    const wrong = wrongCodeFor(code);
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => otp.verify(PHONE, wrong)));
    const codes = results.map((r) => r.reason.code);
    expect(codes.filter((c) => c === 'OTP_INVALID').length).toBeLessThanOrEqual(2);
    expect(codes).toContain('OTP_LOCKED');
    await expect(otp.verify(PHONE, code)).rejects.toMatchObject({ code: 'OTP_LOCKED' });
  });

  it('refuses even the right code once 3 attempts are used, before the lock is written', async () => {
    // Simulates parallel guesses that used up the attempts while the lock write is still in flight.
    const code = await sendAndGetCode();
    await OtpRequest.updateOne({ phone: PHONE }, { $set: { attempts: 3 } });
    await expect(otp.verify(PHONE, code)).rejects.toMatchObject({ status: 400 });
  });

  it('resets the attempt count when a new code is sent', async () => {
    const code = await sendAndGetCode();
    await expect(otp.verify(PHONE, wrongCodeFor(code))).rejects.toMatchObject({ code: 'OTP_INVALID' });
    await expect(otp.verify(PHONE, wrongCodeFor(code))).rejects.toMatchObject({ code: 'OTP_INVALID' });
    clock.advance(30);
    const fresh = await sendAndGetCode();
    await expect(otp.verify(PHONE, wrongCodeFor(fresh))).rejects.toMatchObject({ details: { attemptsLeft: 2 } });
  });
});
