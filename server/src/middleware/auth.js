// Authentication (who are you) and role checks (what may you do).
import { ROLES } from '@antmigo/shared/constants';
import { forbidden, unauthorized } from '../lib/errors.js';
import { ADMIN_ACCESS_COOKIE } from '../modules/auth/cookies.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'antmigo-admin';

/**
 * Apps send `Authorization: Bearer <access token>`. The admin panel uses an httpOnly cookie instead;
 * cookie-authenticated writes must also carry the CSRF header, which a cross-site form cannot set.
 *
 * @param {{ verifyAccess: (token: string) => { userId: string, role: string, sessionId: string } }} tokenService
 */
export function requireAuth(tokenService) {
  return (req, _res, next) => {
    const header = req.get('authorization');
    let token;
    let viaCookie = false;
    if (header?.startsWith('Bearer ')) {
      token = header.slice('Bearer '.length).trim();
    } else if (req.cookies?.[ADMIN_ACCESS_COOKIE]) {
      token = req.cookies[ADMIN_ACCESS_COOKIE];
      viaCookie = true;
    }
    if (!token) return next(unauthorized('AUTH_REQUIRED', 'Please sign in'));

    let claims;
    try {
      claims = tokenService.verifyAccess(token);
    } catch (err) {
      return next(err);
    }

    if (viaCookie) {
      if (claims.role !== ROLES.ADMIN) return next(unauthorized('TOKEN_INVALID'));
      if (!SAFE_METHODS.has(req.method) && req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
        return next(forbidden('CSRF_CHECK_FAILED', 'Request blocked'));
      }
    }

    req.auth = claims;
    next();
  };
}

/**
 * @param {...string} roles
 */
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.auth) return next(unauthorized('AUTH_REQUIRED', 'Please sign in'));
    if (!roles.includes(req.auth.role)) return next(forbidden());
    next();
  };
}

/** For cookie-only admin endpoints (refresh, logout) that run before an access token exists. */
export function requireCsrfHeader(req, _res, next) {
  if (req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) return next(forbidden('CSRF_CHECK_FAILED', 'Request blocked'));
  next();
}
