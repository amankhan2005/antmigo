// httpOnly cookies for the admin panel. SameSite=Strict plus the CSRF header check in middleware/auth.js.
import { TOKENS } from '@antmigo/shared/constants';

export const ADMIN_ACCESS_COOKIE = 'am_access';
export const ADMIN_REFRESH_COOKIE = 'am_refresh';
const ADMIN_REFRESH_PATH = '/auth/admin';

const base = (secure) => ({ httpOnly: true, secure, sameSite: 'strict' });

export function setAdminCookies(res, { accessToken, refreshToken }, { secure }) {
  res.cookie(ADMIN_ACCESS_COOKIE, accessToken, { ...base(secure), path: '/', maxAge: TOKENS.ACCESS_TTL_SECONDS * 1000 });
  res.cookie(ADMIN_REFRESH_COOKIE, refreshToken, {
    ...base(secure),
    path: ADMIN_REFRESH_PATH,
    maxAge: TOKENS.REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearAdminCookies(res, { secure }) {
  res.clearCookie(ADMIN_ACCESS_COOKIE, { ...base(secure), path: '/' });
  res.clearCookie(ADMIN_REFRESH_COOKIE, { ...base(secure), path: ADMIN_REFRESH_PATH });
}
