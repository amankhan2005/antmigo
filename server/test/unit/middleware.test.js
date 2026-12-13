import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { requireAuth, requireRole } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/middleware/error.js';
import { createTokenService } from '../../src/modules/auth/token.service.js';
import { createFakeClock, TEST_ENV } from '../helpers/app.js';

const tokens = createTokenService({
  jwtAccessSecret: TEST_ENV.JWT_ACCESS_SECRET,
  hashSecret: TEST_ENV.HASH_SECRET,
  clock: createFakeClock(),
});
const token = (role) => tokens.signAccess({ userId: '64b000000000000000000001', role, sessionId: '64b000000000000000000002' });

function buildApp() {
  const app = express();
  app.use(cookieParser());
  const auth = requireAuth(tokens);
  app.get('/admin-only', auth, requireRole('admin'), (_req, res) => res.json({ ok: true }));
  app.post('/admin-only', auth, requireRole('admin'), (_req, res) => res.json({ ok: true }));
  app.get('/helpers-and-admins', auth, requireRole('helper', 'admin'), (req, res) => res.json({ role: req.auth.role }));
  app.use(errorHandler({ isProduction: false }));
  return app;
}

describe('requireAuth and requireRole', () => {
  const app = buildApp();

  it('rejects requests without a token', async () => {
    const res = await request(app).get('/admin-only').expect(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rejects the wrong role with 403', async () => {
    const res = await request(app).get('/admin-only').set('Authorization', `Bearer ${token('customer')}`).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('allows any listed role', async () => {
    await request(app).get('/helpers-and-admins').set('Authorization', `Bearer ${token('helper')}`).expect(200, { role: 'helper' });
    await request(app).get('/helpers-and-admins').set('Authorization', `Bearer ${token('customer')}`).expect(403);
  });

  it('accepts an admin access cookie, but requires the CSRF header for writes', async () => {
    const cookie = `am_access=${token('admin')}`;
    await request(app).get('/admin-only').set('Cookie', cookie).expect(200);
    const blocked = await request(app).post('/admin-only').set('Cookie', cookie).expect(403);
    expect(blocked.body.error.code).toBe('CSRF_CHECK_FAILED');
    await request(app).post('/admin-only').set('Cookie', cookie).set('X-Requested-With', 'antmigo-admin').expect(200);
  });

  it('refuses a non-admin token sent as the admin cookie', async () => {
    await request(app).get('/helpers-and-admins').set('Cookie', `am_access=${token('helper')}`).expect(401);
  });

  it('rejects a tampered token', async () => {
    const bad = `${token('admin').slice(0, -2)}xx`;
    const res = await request(app).get('/admin-only').set('Authorization', `Bearer ${bad}`).expect(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });
});

describe('errorHandler', () => {
  const failingApp = (isProduction) => {
    const app = express();
    app.get('/boom', () => {
      throw new Error('database password is hunter2');
    });
    app.use(errorHandler({ isProduction }));
    return app;
  };

  it('never leaks the message or stack trace in production', async () => {
    const res = await request(failingApp(true)).get('/boom').expect(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
    expect(res.text).not.toContain('hunter2');
  });

  it('shows debug details in development', async () => {
    const res = await request(failingApp(false)).get('/boom').expect(500);
    expect(res.body.error.debug.message).toContain('hunter2');
  });
});
