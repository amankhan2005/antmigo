import { Router } from 'express';
import { APP_ROLES, ROLES, TOKENS } from '@antmigo/shared/constants';
import {
  adminGoogleSignInSchema,
  googleSignInSchema,
  otpSendSchema,
  otpVerifySchema,
  refreshSchema,
} from '@antmigo/shared/schemas/auth';
import { badRequest, unauthorized } from '../../lib/errors.js';
import { requireCsrfHeader } from '../../middleware/auth.js';
import { createLimiter } from '../../middleware/rateLimits.js';
import { validateBody } from '../../middleware/validate.js';
import { ADMIN_REFRESH_COOKIE, clearAdminCookies, setAdminCookies } from './cookies.js';

/**
 * Login routes for the apps (SMS OTP, Google) and the admin panel (Google, cookies).
 */
export function createAuthRouter({ config, otpService, tokenService, accountService, googleVerifier, rateLimits }) {
  const router = Router();
  const otpSendLimiter = createLimiter(rateLimits.otpSend, 'RATE_LIMITED');
  const loginLimiter = createLimiter(rateLimits.login, 'RATE_LIMITED');
  const refreshLimiter = createLimiter(rateLimits.refresh, 'RATE_LIMITED');
  const cookieOptions = { secure: config.isProduction };

  const signIn = async (req, role, account) => {
    const tokens = await tokenService.issueSession({ userId: account._id, role, userAgent: req.get('user-agent') });
    return { status: 'signed_in', ...tokens, user: accountService.toPublic(role, account) };
  };

  router.post('/otp/send', otpSendLimiter, validateBody(otpSendSchema), async (req, res) => {
    res.json(await otpService.send(req.body.phone));
  });

  router.post('/otp/verify', loginLimiter, validateBody(otpVerifySchema), async (req, res) => {
    const { phone, code, role, phoneVerifyToken } = req.body;

    // Check the Google link token first, so a bad token doesn't use up the OTP.
    const google = phoneVerifyToken ? tokenService.verifyPhoneVerify(phoneVerifyToken) : null;
    if (google && google.role !== role) throw badRequest('ROLE_MISMATCH', 'Please start Google sign-in again.');

    await otpService.verify(phone, code);
    const allowCreate = role !== ROLES.HELPER || config.helperSignupOpen;
    let account = await accountService.findOrCreateByPhone(role, phone, { allowCreate });
    if (google) account = await accountService.linkGoogle(role, account, google);
    res.json(await signIn(req, role, account));
  });

  router.post('/google', loginLimiter, validateBody(googleSignInSchema), async (req, res) => {
    const { idToken, role } = req.body;
    const identity = await googleVerifier.verify(idToken);
    const account = await accountService.findByGoogleId(role, identity.sub);
    if (accountService.isUsable(role, account)) return res.json(await signIn(req, role, account));

    res.json({
      status: 'phone_verification_required',
      phoneVerifyToken: tokenService.signPhoneVerify({ role, ...identity }),
      expiresIn: TOKENS.PHONE_VERIFY_TTL_SECONDS,
    });
  });

  router.post('/refresh', refreshLimiter, validateBody(refreshSchema), async (req, res) => {
    const rotated = await tokenService.rotate(req.body.refreshToken, { allowedRoles: APP_ROLES });
    const account = await accountService.findById(rotated.role, rotated.userId);
    if (!accountService.isUsable(rotated.role, account)) {
      await tokenService.revokeSession(rotated.sessionId, 'account_unusable');
      throw unauthorized('ACCOUNT_UNAVAILABLE', 'Please sign in again');
    }
    const { accessToken, refreshToken, expiresIn } = rotated;
    res.json({ accessToken, refreshToken, expiresIn });
  });

  router.post('/logout', validateBody(refreshSchema), async (req, res) => {
    await tokenService.revoke(req.body.refreshToken);
    res.status(204).end();
  });

  router.post('/admin/google', loginLimiter, validateBody(adminGoogleSignInSchema), async (req, res) => {
    const identity = await googleVerifier.verify(req.body.idToken);
    const admin = await accountService.adminSignIn(identity);
    const tokens = await tokenService.issueSession({ userId: admin._id, role: ROLES.ADMIN, userAgent: req.get('user-agent') });
    setAdminCookies(res, tokens, cookieOptions);
    res.json({ status: 'signed_in', user: accountService.toPublic(ROLES.ADMIN, admin) });
  });

  router.post('/admin/refresh', refreshLimiter, requireCsrfHeader, async (req, res) => {
    const token = req.cookies?.[ADMIN_REFRESH_COOKIE];
    if (!token) throw unauthorized('AUTH_REQUIRED', 'Please sign in');
    const rotated = await tokenService.rotate(token, { allowedRoles: [ROLES.ADMIN] });
    const admin = await accountService.findById(ROLES.ADMIN, rotated.userId);
    if (!accountService.isUsable(ROLES.ADMIN, admin)) {
      await tokenService.revokeSession(rotated.sessionId, 'account_unusable');
      clearAdminCookies(res, cookieOptions);
      throw unauthorized('ACCOUNT_UNAVAILABLE', 'Please sign in again');
    }
    setAdminCookies(res, rotated, cookieOptions);
    res.json({ user: accountService.toPublic(ROLES.ADMIN, admin) });
  });

  router.post('/admin/logout', requireCsrfHeader, async (req, res) => {
    const token = req.cookies?.[ADMIN_REFRESH_COOKIE];
    if (token) await tokenService.revoke(token);
    clearAdminCookies(res, cookieOptions);
    res.status(204).end();
  });

  return router;
}
