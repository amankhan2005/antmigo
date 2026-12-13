// Access tokens (JWT, 15 min), refresh tokens (opaque, 30 days, rotated, stored as HMAC),
// and the short-lived token that carries a Google identity until the phone is verified.
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { TOKENS } from '@antmigo/shared/constants';
import { addSeconds } from '../../lib/clock.js';
import { unauthorized } from '../../lib/errors.js';
import { hmacHex, randomToken, safeEqualHex } from '../../lib/hash.js';
import { Session } from '../../models/Session.js';

const ISSUER = 'antmigo';
const ACCESS_AUDIENCE = 'antmigo-access';
const PHONE_VERIFY_AUDIENCE = 'antmigo-phone-verify';
const REFRESH_TTL_SECONDS = TOKENS.REFRESH_TTL_DAYS * 24 * 60 * 60;
const REFRESH_FORMAT = /^([a-f0-9]{24})\.([A-Za-z0-9_-]{43})$/;

/**
 * @param {{ jwtAccessSecret: string, hashSecret: string, clock: import('../../lib/clock.js').Clock }} deps
 */
export function createTokenService({ jwtAccessSecret, hashSecret, clock }) {
  const nowSeconds = () => Math.floor(clock.now().getTime() / 1000);
  const hashRefresh = (secret) => hmacHex(hashSecret, 'refresh-token', secret);

  function sign(payload, audience, expiresIn, subject) {
    return jwt.sign({ ...payload, iat: nowSeconds() }, jwtAccessSecret, {
      algorithm: 'HS256',
      issuer: ISSUER,
      audience,
      expiresIn,
      ...(subject && { subject }),
    });
  }

  function verify(token, audience) {
    try {
      return jwt.verify(token, jwtAccessSecret, {
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience,
        clockTimestamp: nowSeconds(),
      });
    } catch (err) {
      if (err.name === 'TokenExpiredError') throw unauthorized('TOKEN_EXPIRED', 'Your session has expired');
      throw unauthorized('TOKEN_INVALID', 'Please sign in again');
    }
  }

  function parseRefresh(refreshToken) {
    const match = REFRESH_FORMAT.exec(refreshToken ?? '');
    return match ? { sessionId: match[1], secret: match[2] } : null;
  }

  function signAccess({ userId, role, sessionId }) {
    return sign({ role, sid: String(sessionId) }, ACCESS_AUDIENCE, TOKENS.ACCESS_TTL_SECONDS, String(userId));
  }

  async function revokeAllForUser(userId, role, reason) {
    await Session.updateMany({ userId, role, revokedAt: null }, { $set: { revokedAt: clock.now(), revokedReason: reason } });
  }

  return {
    signAccess,

    /** @returns {{ userId: string, role: string, sessionId: string }} */
    verifyAccess(token) {
      const claims = verify(token, ACCESS_AUDIENCE);
      return { userId: claims.sub, role: claims.role, sessionId: claims.sid };
    },

    /**
     * @param {{ role: string, sub: string, email?: string, name?: string }} identity
     */
    signPhoneVerify({ role, sub, email, name }) {
      return sign({ role, gsub: sub, email, name }, PHONE_VERIFY_AUDIENCE, TOKENS.PHONE_VERIFY_TTL_SECONDS);
    },

    /** @returns {{ role: string, sub: string, email?: string, name?: string }} */
    verifyPhoneVerify(token) {
      const claims = verify(token, PHONE_VERIFY_AUDIENCE);
      return { role: claims.role, sub: claims.gsub, email: claims.email, name: claims.name };
    },

    /**
     * Start a new session for a signed-in user.
     *
     * @param {{ userId: unknown, role: string, userAgent?: string }} params
     */
    async issueSession({ userId, role, userAgent }) {
      const now = clock.now();
      const sessionId = new mongoose.Types.ObjectId();
      const secret = randomToken(32);
      await Session.create({
        _id: sessionId,
        userId,
        role,
        tokenHash: hashRefresh(secret),
        expiresAt: addSeconds(now, REFRESH_TTL_SECONDS),
        lastUsedAt: now,
        userAgent: userAgent?.slice(0, 300),
      });
      return {
        accessToken: signAccess({ userId, role, sessionId }),
        refreshToken: `${sessionId}.${secret}`,
        expiresIn: TOKENS.ACCESS_TTL_SECONDS,
      };
    },

    /**
     * Exchange a refresh token for a new access + refresh pair. Presenting an already-rotated
     * token means it was copied: every session of that user is revoked.
     *
     * @param {string} refreshToken
     * @param {{ allowedRoles: readonly string[] }} options
     */
    async rotate(refreshToken, { allowedRoles }) {
      const now = clock.now();
      const parsed = parseRefresh(refreshToken);
      if (!parsed) throw unauthorized('REFRESH_INVALID', 'Please sign in again');

      const session = await Session.findById(parsed.sessionId).lean();
      if (!session || session.revokedAt || session.expiresAt <= now || !allowedRoles.includes(session.role)) {
        throw unauthorized('REFRESH_INVALID', 'Please sign in again');
      }

      if (!safeEqualHex(hashRefresh(parsed.secret), session.tokenHash)) {
        await revokeAllForUser(session.userId, session.role, 'refresh_token_reuse');
        throw unauthorized('REFRESH_REUSED', 'Please sign in again');
      }

      const secret = randomToken(32);
      const updated = await Session.findOneAndUpdate(
        { _id: session._id, tokenHash: session.tokenHash, revokedAt: null },
        { $set: { tokenHash: hashRefresh(secret), expiresAt: addSeconds(now, REFRESH_TTL_SECONDS), lastUsedAt: now } },
        { returnDocument: 'after' },
      ).lean();
      if (!updated) throw unauthorized('REFRESH_INVALID', 'Please sign in again');

      return {
        accessToken: signAccess({ userId: session.userId, role: session.role, sessionId: session._id }),
        refreshToken: `${session._id}.${secret}`,
        expiresIn: TOKENS.ACCESS_TTL_SECONDS,
        userId: String(session.userId),
        role: session.role,
        sessionId: String(session._id),
      };
    },

    /** Sign out one device. Silently ignores unknown or invalid tokens. */
    async revoke(refreshToken) {
      const parsed = parseRefresh(refreshToken);
      if (!parsed) return;
      const session = await Session.findById(parsed.sessionId).lean();
      if (!session || !safeEqualHex(hashRefresh(parsed.secret), session.tokenHash)) return;
      await Session.updateOne({ _id: session._id, revokedAt: null }, { $set: { revokedAt: clock.now(), revokedReason: 'logout' } });
    },

    async revokeSession(sessionId, reason) {
      await Session.updateOne({ _id: sessionId, revokedAt: null }, { $set: { revokedAt: clock.now(), revokedReason: reason } });
    },

    revokeAllForUser,
  };
}
