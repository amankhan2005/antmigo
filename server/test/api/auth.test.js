import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { Admin } from '../../src/models/Admin.js';
import { Customer } from '../../src/models/Customer.js';
import { Session } from '../../src/models/Session.js';
import { DEFAULT_RATE_LIMITS } from '../../src/middleware/rateLimits.js';
import { buildTestApp } from '../helpers/app.js';
import { useTestDb } from '../helpers/db.js';

useTestDb();

const PHONE = '+919876543210';
const CSRF = ['X-Requested-With', 'antmigo-admin'];
let ctx;

beforeEach(() => {
  ctx = buildTestApp();
});

const api = () => request(ctx.app);

/** Request an OTP and return the code the fake SMS provider received. */
async function requestCode(phone = PHONE) {
  ctx.clock.advance(31); // stay clear of the 30-second resend limit between logins
  await api().post('/auth/otp/send').send({ phone }).expect(200);
  return ctx.sms.lastCode(phone);
}

async function otpLogin({ phone = PHONE, role = 'customer', phoneVerifyToken } = {}) {
  const code = await requestCode(phone);
  const res = await api().post('/auth/otp/verify').send({ phone, code, role, phoneVerifyToken });
  return res;
}

const bearer = (token) => ['Authorization', `Bearer ${token}`];

const cookieValue = (res, name) =>
  res.headers['set-cookie']
    ?.find((cookie) => cookie.startsWith(`${name}=`))
    ?.split(';')[0]
    .slice(name.length + 1);

describe('SMS OTP login', () => {
  it('signs a customer in and returns their account from /me', async () => {
    const send = await api().post('/auth/otp/send').send({ phone: '98765 43210' }).expect(200);
    expect(send.body).toEqual({ resendAfterSeconds: 30, expiresInSeconds: 300 });

    const code = ctx.sms.lastCode(PHONE);
    const res = await api().post('/auth/otp/verify').send({ phone: '9876543210', code, role: 'customer' }).expect(200);
    expect(res.body).toMatchObject({ status: 'signed_in', expiresIn: 900, user: { role: 'customer', phone: PHONE, googleLinked: false } });
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toMatch(/^[a-f0-9]{24}\./);

    const me = await api().get('/me').set(...bearer(res.body.accessToken)).expect(200);
    expect(me.body.user).toEqual(res.body.user);
  });

  it('gives the same phone separate customer and helper accounts', async () => {
    const customer = await otpLogin({ role: 'customer' });
    const helper = await otpLogin({ role: 'helper' });
    expect(helper.status).toBe(200);
    expect(helper.body.user).toMatchObject({ role: 'helper', phone: PHONE, verificationStatus: 'pending', status: 'active' });
    expect(helper.body.user.id).not.toBe(customer.body.user.id);

    const again = await otpLogin({ role: 'customer' });
    expect(again.body.user.id).toBe(customer.body.user.id);
  });

  it('rejects a wrong code with attempts left', async () => {
    const code = await requestCode();
    const wrong = code === '000000' ? '111111' : '000000';
    const res = await api().post('/auth/otp/verify').send({ phone: PHONE, code: wrong, role: 'customer' }).expect(400);
    expect(res.body.error).toMatchObject({ code: 'OTP_INVALID', details: { attemptsLeft: 2 } });
  });

  it('returns 429 with Retry-After when resending too soon', async () => {
    await requestCode();
    const res = await api().post('/auth/otp/send').send({ phone: PHONE }).expect(429);
    expect(res.body.error.code).toBe('OTP_RESEND_TOO_SOON');
    expect(res.headers['retry-after']).toBe('30');
  });

  it('validates request bodies', async () => {
    const res = await api().post('/auth/otp/send').send({ phone: '12345' }).expect(400);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_ERROR', details: [{ path: 'phone' }] });

    const role = await api().post('/auth/otp/verify').send({ phone: PHONE, code: '123456', role: 'admin' }).expect(400);
    expect(role.body.error.details[0].path).toBe('role');

    const json = await api().post('/auth/otp/send').set('Content-Type', 'application/json').send('{"phone":').expect(400);
    expect(json.body.error.code).toBe('INVALID_JSON');
  });

  it('limits OTP sends per IP address', async () => {
    ctx = buildTestApp({ rateLimits: { ...DEFAULT_RATE_LIMITS, otpSend: { windowMs: 60_000, limit: 2 } } });
    await api().post('/auth/otp/send').send({ phone: '9000000001' }).expect(200);
    await api().post('/auth/otp/send').send({ phone: '9000000002' }).expect(200);
    const res = await api().post('/auth/otp/send').send({ phone: '9000000003' }).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('access and refresh tokens', () => {
  it('expires access tokens after 15 minutes', async () => {
    const { body } = await otpLogin();
    ctx.clock.advance(15 * 60 - 1);
    await api().get('/me').set(...bearer(body.accessToken)).expect(200);
    ctx.clock.advance(1);
    const res = await api().get('/me').set(...bearer(body.accessToken)).expect(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('requires a token for /me', async () => {
    const res = await api().get('/me').expect(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rotates refresh tokens, stores only hashes, and treats reuse as theft', async () => {
    const { body: login } = await otpLogin();
    const session = await Session.findOne().lean();
    expect(session.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(login.refreshToken).not.toContain(session.tokenHash);

    const first = await api().post('/auth/refresh').send({ refreshToken: login.refreshToken }).expect(200);
    expect(first.body.refreshToken).not.toBe(login.refreshToken);
    await api().get('/me').set(...bearer(first.body.accessToken)).expect(200);

    const second = await api().post('/auth/refresh').send({ refreshToken: first.body.refreshToken }).expect(200);

    // Someone replays the old token: every session of this user is revoked.
    const reuse = await api().post('/auth/refresh').send({ refreshToken: login.refreshToken }).expect(401);
    expect(reuse.body.error.code).toBe('REFRESH_REUSED');
    const after = await api().post('/auth/refresh').send({ refreshToken: second.body.refreshToken }).expect(401);
    expect(after.body.error.code).toBe('REFRESH_INVALID');
  });

  it('expires refresh tokens after 30 days without use', async () => {
    const { body } = await otpLogin();
    ctx.clock.advance(30 * 24 * 3600);
    await api().post('/auth/refresh').send({ refreshToken: body.refreshToken }).expect(401);
  });

  it('signs out one device on logout', async () => {
    const phoneA = await otpLogin();
    const phoneB = await otpLogin();
    await api().post('/auth/logout').send({ refreshToken: phoneA.body.refreshToken }).expect(204);
    await api().post('/auth/refresh').send({ refreshToken: phoneA.body.refreshToken }).expect(401);
    await api().post('/auth/refresh').send({ refreshToken: phoneB.body.refreshToken }).expect(200);
  });

  it('rejects malformed refresh tokens', async () => {
    const res = await api().post('/auth/refresh').send({ refreshToken: 'not-a-token' }).expect(401);
    expect(res.body.error.code).toBe('REFRESH_INVALID');
  });
});

describe('Google sign-in for the apps', () => {
  const googleToken = (sub = 'g-123', email = 'asha@example.com') => `mock:${sub}:${email}:Asha Rao`;

  it('asks for phone verification first, then links Google to the account', async () => {
    const first = await api().post('/auth/google').send({ idToken: googleToken(), role: 'customer' }).expect(200);
    expect(first.body).toMatchObject({ status: 'phone_verification_required', expiresIn: 600 });
    expect(first.body.accessToken).toBeUndefined();

    const verified = await otpLogin({ phoneVerifyToken: first.body.phoneVerifyToken });
    expect(verified.status).toBe(200);
    expect(verified.body.user).toMatchObject({ googleLinked: true, email: 'asha@example.com', name: 'Asha Rao', phone: PHONE });

    const again = await api().post('/auth/google').send({ idToken: googleToken(), role: 'customer' }).expect(200);
    expect(again.body).toMatchObject({ status: 'signed_in', user: { id: verified.body.user.id } });
  });

  it('keeps Google links per role', async () => {
    const start = await api().post('/auth/google').send({ idToken: googleToken(), role: 'customer' });
    await otpLogin({ phoneVerifyToken: start.body.phoneVerifyToken });
    const helper = await api().post('/auth/google').send({ idToken: googleToken(), role: 'helper' }).expect(200);
    expect(helper.body.status).toBe('phone_verification_required');
  });

  it('refuses a link token issued for another role', async () => {
    const start = await api().post('/auth/google').send({ idToken: googleToken(), role: 'helper' });
    const res = await otpLogin({ role: 'customer', phoneVerifyToken: start.body.phoneVerifyToken });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('ROLE_MISMATCH');
  });

  it('refuses to link a phone that already has a different Google account', async () => {
    const a = await api().post('/auth/google').send({ idToken: googleToken('g-a', 'a@example.com'), role: 'customer' });
    await otpLogin({ phoneVerifyToken: a.body.phoneVerifyToken });
    const b = await api().post('/auth/google').send({ idToken: googleToken('g-b', 'b@example.com'), role: 'customer' });
    const res = await otpLogin({ phoneVerifyToken: b.body.phoneVerifyToken });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PHONE_LINKED_TO_OTHER_GOOGLE');
  });

  it('refuses to link one Google account to a second phone', async () => {
    const a = await api().post('/auth/google').send({ idToken: googleToken(), role: 'customer' });
    await otpLogin({ phoneVerifyToken: a.body.phoneVerifyToken });
    const res = await otpLogin({ phone: '+919999999999', phoneVerifyToken: a.body.phoneVerifyToken });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('GOOGLE_LINKED_TO_OTHER_PHONE');
    expect(await Customer.countDocuments({ googleId: 'g-123' })).toBe(1);
  });

  it('rejects an invalid Google token', async () => {
    const res = await api().post('/auth/google').send({ idToken: 'garbage', role: 'customer' }).expect(401);
    expect(res.body.error.code).toBe('GOOGLE_TOKEN_INVALID');
  });
});

describe('admin sign-in (Google, httpOnly cookies)', () => {
  const ADMIN_TOKEN = 'mock:g-admin:owner@example.com:Owner';

  beforeEach(async () => {
    await Admin.create({ email: 'owner@example.com', role: 'owner' });
  });

  it('signs in a listed admin with secure httpOnly cookies', async () => {
    const res = await api().post('/auth/admin/google').send({ idToken: ADMIN_TOKEN }).expect(200);
    expect(res.body).toMatchObject({ status: 'signed_in', user: { role: 'admin', email: 'owner@example.com', adminRole: 'owner' } });
    expect(res.body.accessToken).toBeUndefined();

    const cookies = res.headers['set-cookie'].join('\n');
    expect(cookies).toMatch(/am_access=[^;]+; Max-Age=900; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Strict/);
    expect(cookies).toMatch(/am_refresh=[^;]+; Max-Age=2592000; Path=\/auth\/admin; Expires=[^;]+; HttpOnly; SameSite=Strict/);

    const me = await api().get('/me').set('Cookie', `am_access=${cookieValue(res, 'am_access')}`).expect(200);
    expect(me.body.user.role).toBe('admin');
  });

  it('refuses emails that are not in the admins collection, and inactive admins', async () => {
    const stranger = await api().post('/auth/admin/google').send({ idToken: 'mock:g-x:someone@example.com' }).expect(403);
    expect(stranger.body.error.code).toBe('NOT_AN_ADMIN');

    await Admin.updateOne({ email: 'owner@example.com' }, { active: false });
    await api().post('/auth/admin/google').send({ idToken: ADMIN_TOKEN }).expect(403);
  });

  it('refuses a different Google account using an admin email already linked', async () => {
    await api().post('/auth/admin/google').send({ idToken: ADMIN_TOKEN }).expect(200);
    await api().post('/auth/admin/google').send({ idToken: 'mock:g-other:owner@example.com' }).expect(403);
  });

  it('refreshes and logs out with the cookie, only with the CSRF header', async () => {
    const login = await api().post('/auth/admin/google').send({ idToken: ADMIN_TOKEN });
    const refreshCookie = `am_refresh=${cookieValue(login, 'am_refresh')}`;

    const blocked = await api().post('/auth/admin/refresh').set('Cookie', refreshCookie).expect(403);
    expect(blocked.body.error.code).toBe('CSRF_CHECK_FAILED');

    const refreshed = await api().post('/auth/admin/refresh').set('Cookie', refreshCookie).set(...CSRF).expect(200);
    expect(refreshed.body.user.role).toBe('admin');
    const newRefreshCookie = `am_refresh=${cookieValue(refreshed, 'am_refresh')}`;

    const logout = await api().post('/auth/admin/logout').set('Cookie', newRefreshCookie).set(...CSRF).expect(204);
    expect(logout.headers['set-cookie'].join('\n')).toMatch(/am_refresh=;/);
    await api().post('/auth/admin/refresh').set('Cookie', newRefreshCookie).set(...CSRF).expect(401);
  });

  it('does not accept admin refresh tokens on the app refresh endpoint', async () => {
    const login = await api().post('/auth/admin/google').send({ idToken: ADMIN_TOKEN });
    const res = await api().post('/auth/refresh').send({ refreshToken: cookieValue(login, 'am_refresh') }).expect(401);
    expect(res.body.error.code).toBe('REFRESH_INVALID');
  });

  it('does not accept app refresh tokens on the admin refresh endpoint', async () => {
    const { body } = await otpLogin();
    await api().post('/auth/admin/refresh').set('Cookie', `am_refresh=${body.refreshToken}`).set(...CSRF).expect(401);
  });
});

describe('HTTP hardening', () => {
  it('sets security headers and hides Express', async () => {
    const res = await api().get('/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('allows CORS only from configured origins', async () => {
    const allowed = await api().get('/health').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const other = await api().get('/health').set('Origin', 'https://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('returns JSON 404s', async () => {
    const res = await api().get('/nope').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
