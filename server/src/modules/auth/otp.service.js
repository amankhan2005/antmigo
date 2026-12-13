// Login OTP: 6 digits, 5-minute expiry, stored only as an HMAC.
// Limits: resend after 30 s, 5 SMS per number per hour, 10 per day (resets at midnight IST),
// and 3 wrong attempts lock the number for 1 minute and void the code.
import { LOGIN_OTP } from '@antmigo/shared/constants';
import { addSeconds, istDayNumber, secondsUntilIstMidnight } from '../../lib/clock.js';
import { badRequest, tooManyRequests } from '../../lib/errors.js';
import { hmacHex, randomDigits, safeEqualHex } from '../../lib/hash.js';
import { OtpRequest } from '../../models/OtpRequest.js';

const HOUR_SECONDS = 60 * 60;
const PURGE_AFTER_SECONDS = 25 * HOUR_SECONDS; // outlives both the hourly and the daily window

const secondsBetween = (later, earlier) => Math.max(1, Math.ceil((later.getTime() - earlier.getTime()) / 1000));

const lockedError = (now, lockedUntil) =>
  tooManyRequests('OTP_LOCKED', 'Too many wrong codes. Please wait a minute and request a new code.', secondsBetween(lockedUntil, now));

/**
 * Work out the new send counters, or throw if this send is not allowed. Pure, so it is easy to test.
 *
 * @param {object | null} doc  Current otp_requests document for the phone.
 * @param {Date} now
 */
export function nextSendCounters(doc, now) {
  if (doc?.lockedUntil && doc.lockedUntil > now) throw lockedError(now, doc.lockedUntil);

  if (doc?.lastSentAt) {
    const resendAt = addSeconds(doc.lastSentAt, LOGIN_OTP.RESEND_AFTER_SECONDS);
    if (resendAt > now) {
      throw tooManyRequests('OTP_RESEND_TOO_SOON', 'Please wait before requesting another code.', secondsBetween(resendAt, now));
    }
  }

  const today = istDayNumber(now);
  const sendsToday = doc?.istDay === today ? doc.sendsToday : 0;
  if (sendsToday >= LOGIN_OTP.MAX_SENDS_PER_DAY) {
    throw tooManyRequests('OTP_DAILY_LIMIT', 'Too many codes requested today. Please try again tomorrow.', secondsUntilIstMidnight(now));
  }

  const windowOpen = doc?.hourWindowStart && addSeconds(doc.hourWindowStart, HOUR_SECONDS) > now;
  const hourWindowStart = windowOpen ? doc.hourWindowStart : now;
  const sendsThisHour = windowOpen ? doc.sendsThisHour : 0;
  if (sendsThisHour >= LOGIN_OTP.MAX_SENDS_PER_HOUR) {
    throw tooManyRequests(
      'OTP_HOURLY_LIMIT',
      'Too many codes requested. Please try again later.',
      secondsBetween(addSeconds(hourWindowStart, HOUR_SECONDS), now),
    );
  }

  return { hourWindowStart, sendsThisHour: sendsThisHour + 1, istDay: today, sendsToday: sendsToday + 1 };
}

/**
 * @param {{ hashSecret: string, clock: import('../../lib/clock.js').Clock, sms: import('../../providers/sms/index.js').SmsProvider }} deps
 */
export function createOtpService({ hashSecret, clock, sms }) {
  const hashCode = (phone, code) => hmacHex(hashSecret, 'login-otp', `${phone}:${code}`);

  return {
    /**
     * Generate, store (hashed) and send a login OTP.
     *
     * @param {string} phone  Normalised +91 number.
     */
    async send(phone) {
      const now = clock.now();
      const doc = await OtpRequest.findOne({ phone }).lean();
      const counters = nextSendCounters(doc, now);

      const code = randomDigits(LOGIN_OTP.LENGTH);
      const update = {
        $set: {
          ...counters,
          otpHash: hashCode(phone, code),
          expiresAt: addSeconds(now, LOGIN_OTP.TTL_SECONDS),
          attempts: 0,
          lockedUntil: null,
          lastSentAt: now,
          purgeAt: addSeconds(now, PURGE_AFTER_SECONDS),
        },
      };

      // Optimistic lock on lastSentAt: of two concurrent sends, only one gets through.
      try {
        // For a first send, the filter on lastSentAt: null makes a concurrent second insert hit the unique phone index.
        const result = doc
          ? await OtpRequest.updateOne({ _id: doc._id, lastSentAt: doc.lastSentAt }, update)
          : await OtpRequest.updateOne({ phone, lastSentAt: null }, update, { upsert: true });
        if (result.modifiedCount + result.upsertedCount !== 1) throw new Error('concurrent send');
      } catch (err) {
        if (err.code === 11000 || err.message === 'concurrent send') {
          throw tooManyRequests('OTP_RESEND_TOO_SOON', 'Please wait before requesting another code.', LOGIN_OTP.RESEND_AFTER_SECONDS);
        }
        throw err;
      }

      await sms.sendLoginOtp(phone, code);
      return { resendAfterSeconds: LOGIN_OTP.RESEND_AFTER_SECONDS, expiresInSeconds: LOGIN_OTP.TTL_SECONDS };
    },

    /**
     * Check a login OTP. Consumes it on success. Throws on any failure.
     *
     * @param {string} phone
     * @param {string} code
     */
    async verify(phone, code) {
      const now = clock.now();

      // Reserve an attempt atomically, so parallel guesses can't exceed the limit.
      const doc = await OtpRequest.findOneAndUpdate(
        {
          phone,
          otpHash: { $type: 'string' },
          expiresAt: { $gt: now },
          attempts: { $lt: LOGIN_OTP.MAX_WRONG_ATTEMPTS },
          $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
        },
        { $inc: { attempts: 1 } },
        { returnDocument: 'after' },
      ).lean();

      if (!doc) {
        const current = await OtpRequest.findOne({ phone }).lean();
        if (current?.lockedUntil && current.lockedUntil > now) throw lockedError(now, current.lockedUntil);
        if (current?.otpHash && current.expiresAt <= now) {
          throw badRequest('OTP_EXPIRED', 'This code has expired. Please request a new one.');
        }
        throw badRequest('OTP_NOT_REQUESTED', 'Please request a new code.');
      }

      if (safeEqualHex(doc.otpHash, hashCode(phone, code))) {
        const consumed = await OtpRequest.updateOne(
          { _id: doc._id, otpHash: doc.otpHash },
          { $set: { otpHash: null, expiresAt: null, attempts: 0 } },
        );
        if (consumed.modifiedCount !== 1) throw badRequest('OTP_NOT_REQUESTED', 'Please request a new code.');
        return;
      }

      if (doc.attempts >= LOGIN_OTP.MAX_WRONG_ATTEMPTS) {
        const lockedUntil = addSeconds(now, LOGIN_OTP.LOCK_SECONDS);
        await OtpRequest.updateOne({ _id: doc._id }, { $set: { otpHash: null, expiresAt: null, lockedUntil } });
        throw lockedError(now, lockedUntil);
      }

      throw badRequest('OTP_INVALID', 'Wrong code. Please check and try again.', {
        details: { attemptsLeft: LOGIN_OTP.MAX_WRONG_ATTEMPTS - doc.attempts },
      });
    },
  };
}
