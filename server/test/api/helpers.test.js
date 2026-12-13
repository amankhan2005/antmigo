import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { requireAuth } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/middleware/error.js';
import { requireVerifiedHelper } from '../../src/middleware/requireVerifiedHelper.js';
import { Admin } from '../../src/models/Admin.js';
import { DocumentAccessLog } from '../../src/models/DocumentAccessLog.js';
import { Helper } from '../../src/models/Helper.js';
import { createTokenService } from '../../src/modules/auth/token.service.js';
import { createOnboardingService } from '../../src/modules/helpers/onboarding.service.js';
import { buildTestApp, createLogCapture, TEST_ENV } from '../helpers/app.js';
import { useTestDb } from '../helpers/db.js';
import { JPEG, PDF, PNG, TEXT, WEBP } from '../helpers/files.js';

useTestDb();

const HELPER_PHONE = '+919811100001';
const CSRF = ['X-Requested-With', 'antmigo-admin'];
const DAY = 24 * 3600;
let ctx;

beforeEach(() => {
  ctx = buildTestApp();
});

const api = () => request(ctx.app);
const bearer = (token) => ['Authorization', `Bearer ${token}`];

const application = (overrides = {}) => ({
  name: 'Ravi Kumar',
  email: 'ravi@example.com',
  address: { line: '12 MG Road, Indiranagar', city: 'Bengaluru', pincode: '560038' },
  emergencyContact: { name: 'Sita Kumar', relation: 'Sister', phone: '9811122233' },
  payoutUpi: 'ravi@okaxis',
  idType: 'voter_id',
  idLast4: 'AB12',
  declarationAccepted: true,
  declarationVersion: 1,
  consentAccepted: true,
  consentVersion: 1,
  ...overrides,
});

async function login(phone, role) {
  ctx.clock.advance(31);
  await api().post('/auth/otp/send').send({ phone }).expect(200);
  return api().post('/auth/otp/verify').send({ phone, code: ctx.sms.lastCode(phone), role });
}

async function helperLogin(phone = HELPER_PHONE) {
  const res = await login(phone, 'helper');
  expect(res.status).toBe(200);
  return { token: res.body.accessToken, id: res.body.user.id };
}

async function adminLogin() {
  await Admin.updateOne({ email: 'owner@example.com' }, { $set: { role: 'owner', active: true } }, { upsert: true });
  const res = await api().post('/auth/admin/google').send({ idToken: 'mock:g-admin:owner@example.com' }).expect(200);
  const cookie = res.headers['set-cookie'].find((c) => c.startsWith('am_access=')).split(';')[0];
  return { cookie, id: res.body.user.id };
}

function upload(token, kind, data, { idType, filename = 'upload.bin' } = {}) {
  let req = api().put(`/helpers/me/documents/${kind}`).set(...bearer(token));
  if (idType) req = req.field('idType', idType);
  return req.attach('file', data, filename);
}

async function submitApplication(token, overrides = {}) {
  const idType = overrides.idType ?? 'voter_id';
  await upload(token, 'selfie', JPEG).expect(200);
  await upload(token, 'id_front', PNG, { idType }).expect(200);
  return api().post('/helpers/apply').set(...bearer(token)).send(application(overrides));
}

const helperFiles = (helperId) => {
  const dir = path.join(ctx.uploadsDir, 'helpers', helperId);
  return existsSync(dir) ? readdirSync(dir) : [];
};

const admin = (cookie) => ({
  get: (url) => api().get(url).set('Cookie', cookie),
  post: (url) => api().post(url).set('Cookie', cookie).set(...CSRF),
});

describe('HELPER_SIGNUP_OPEN=false', () => {
  beforeEach(() => {
    ctx = buildTestApp({ env: { HELPER_SIGNUP_OPEN: 'false' } });
  });

  it('refuses new helper accounts but lets existing helpers and customers sign in', async () => {
    const fresh = await login(HELPER_PHONE, 'helper');
    expect(fresh.status).toBe(403);
    expect(fresh.body.error.code).toBe('HELPER_SIGNUP_CLOSED');
    expect(await Helper.countDocuments()).toBe(0);

    await Helper.create({ phone: '+919811100009', name: 'Seeded helper', verificationStatus: 'verified' });
    expect((await login('+919811100009', 'helper')).status).toBe(200);
    expect((await login(HELPER_PHONE, 'customer')).status).toBe(200);
  });

  it('refuses uploads and applications, but still shows the status', async () => {
    await Helper.create({ phone: HELPER_PHONE });
    const { token } = await helperLogin();
    const res = await upload(token, 'selfie', JPEG).expect(403);
    expect(res.body.error.code).toBe('HELPER_SIGNUP_CLOSED');
    await api().post('/helpers/apply').set(...bearer(token)).send(application()).expect(403);

    const status = await api().get('/helpers/me/application').set(...bearer(token)).expect(200);
    expect(status.body.application.stage).toBe('not_applied');
    await api().get('/public/config').expect(200, { helperSignupOpen: false, allowedIdTypes: ['masked_aadhaar', 'voter_id', 'driving_licence'], rejectedDocsRetentionDays: 30 });
  });
});

describe('document uploads', () => {
  it('stores a selfie privately and never returns the storage key', async () => {
    const { token, id } = await helperLogin();
    const res = await upload(token, 'selfie', JPEG, { filename: 'me.jpg' }).expect(200);
    expect(res.body.application.documents.selfie).toMatchObject({ uploaded: true, contentType: 'image/jpeg', size: JPEG.length });
    expect(res.text).not.toContain('helpers/');
    expect(helperFiles(id)).toHaveLength(1);
    expect(helperFiles(id)[0]).toMatch(/^selfie-[0-9a-f-]{36}\.jpg$/);
  });

  it('identifies files by content, not by name', async () => {
    const { token } = await helperLogin();
    const res = await upload(token, 'selfie', TEXT, { filename: 'photo.png' }).expect(400);
    expect(res.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    await upload(token, 'selfie', WEBP, { filename: 'whatever.txt' }).expect(200);
  });

  it('takes only images for the masked Aadhaar, and PDFs for voter ID and driving licence', async () => {
    const { token } = await helperLogin();
    const aadhaarPdf = await upload(token, 'id_front', PDF, { idType: 'masked_aadhaar' }).expect(400);
    expect(aadhaarPdf.body.error).toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED', message: 'Please upload a photo or screenshot (JPEG, PNG or WebP).' });
    await upload(token, 'id_front', PNG, { idType: 'masked_aadhaar' }).expect(200);
    await upload(token, 'id_front', PDF, { idType: 'voter_id' }).expect(200);
    await upload(token, 'id_back', PDF, { idType: 'driving_licence' }).expect(200);
    await upload(token, 'selfie', PDF).expect(400);
  });

  it('needs an allowed ID type for ID documents', async () => {
    ctx = buildTestApp({ env: { ALLOWED_ID_TYPES: 'voter_id,driving_licence' } });
    const { token } = await helperLogin();
    expect((await upload(token, 'id_front', PNG).expect(400)).body.error.code).toBe('ID_TYPE_REQUIRED');
    expect((await upload(token, 'id_front', PNG, { idType: 'masked_aadhaar' }).expect(400)).body.error.code).toBe('ID_TYPE_NOT_ALLOWED');
    expect((await upload(token, 'id_front', PNG, { idType: 'passport' }).expect(400)).body.error.code).toBe('ID_TYPE_NOT_ALLOWED');
    expect((await api().get('/public/config')).body.allowedIdTypes).toEqual(['voter_id', 'driving_licence']);
  });

  it('refuses files over 5 MB', async () => {
    const { token } = await helperLogin();
    const big = Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]);
    const res = await upload(token, 'selfie', big).expect(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('deletes the old file when a document is replaced', async () => {
    const { token, id } = await helperLogin();
    await upload(token, 'selfie', JPEG).expect(200);
    await upload(token, 'selfie', PNG).expect(200);
    expect(helperFiles(id)).toEqual([expect.stringMatching(/^selfie-.*\.png$/)]);
  });

  it('drops the other side of the ID when the ID type changes', async () => {
    const { token, id } = await helperLogin();
    await upload(token, 'id_front', PNG, { idType: 'voter_id' }).expect(200);
    await upload(token, 'id_back', PNG, { idType: 'voter_id' }).expect(200);
    const res = await upload(token, 'id_front', JPEG, { idType: 'driving_licence' }).expect(200);
    expect(res.body.application.documents.id_back).toEqual({ uploaded: false });
    expect(helperFiles(id)).toEqual([expect.stringMatching(/^id_front-.*\.jpg$/)]);
  });

  it('rejects unknown kinds, missing files and other roles', async () => {
    const { token } = await helperLogin();
    await upload(token, 'passport_photo', PNG).expect(404);
    const missing = await api().put('/helpers/me/documents/selfie').set(...bearer(token)).field('note', 'no file').expect(400);
    expect(missing.body.error.code).toBe('FILE_REQUIRED');

    const customer = await login('+919811100002', 'customer');
    await upload(customer.body.accessToken, 'selfie', PNG).expect(403);
    await api().put('/helpers/me/documents/selfie').attach('file', PNG, 'x.png').expect(401);
  });
});

describe('applying', () => {
  it('needs the selfie and ID front first', async () => {
    const { token } = await helperLogin();
    const res = await api().post('/helpers/apply').set(...bearer(token)).send(application()).expect(400);
    expect(res.body.error).toMatchObject({ code: 'DOCUMENTS_MISSING', details: { missing: ['selfie', 'id_front'] } });
  });

  it('refuses a full ID number', async () => {
    const { token } = await helperLogin();
    await upload(token, 'selfie', JPEG).expect(200);
    await upload(token, 'id_front', PNG, { idType: 'voter_id' }).expect(200);
    const res = await api().post('/helpers/apply').set(...bearer(token)).send(application({ idLast4: 'ABC1234567' })).expect(400);
    expect(res.body.error.details).toEqual([{ path: 'idLast4', message: 'Enter only the last 4 characters of the ID number' }]);
    expect(await Helper.countDocuments({ appliedAt: { $exists: true } })).toBe(0);
  });

  it('needs the uploaded ID to match the chosen ID type', async () => {
    const { token } = await helperLogin();
    await upload(token, 'selfie', JPEG).expect(200);
    await upload(token, 'id_front', PNG, { idType: 'voter_id' }).expect(200);
    const res = await api().post('/helpers/apply').set(...bearer(token)).send(application({ idType: 'driving_licence' })).expect(400);
    expect(res.body.error.code).toBe('ID_TYPE_MISMATCH');
  });

  it('needs an emergency contact other than the helper', async () => {
    const { token } = await helperLogin();
    const res = await submitApplication(token, { emergencyContact: { name: 'Me', relation: 'Self', phone: HELPER_PHONE } });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('emergencyContact.phone');
  });

  it('records the application with only the last 4 characters of the ID and the declaration time', async () => {
    const { token, id } = await helperLogin();
    const res = await submitApplication(token, { idLast4: 'ab12' });
    expect(res.status).toBe(201);
    expect(res.body.application).toMatchObject({ stage: 'under_review', verificationStatus: 'pending', idType: 'voter_id' });

    const helper = await Helper.findById(id).lean();
    expect(helper).toMatchObject({
      idType: 'voter_id',
      idLast4: 'AB12',
      declarationVersion: 1,
      consentVersion: 1,
      payoutUpi: 'ravi@okaxis',
      emergencyContact: { phone: '+919811122233' },
    });
    expect(helper.declarationAcceptedAt).toEqual(ctx.clock.now());
    expect(helper.appliedAt).toEqual(ctx.clock.now());
  });

  it('locks the application while it is under review', async () => {
    const { token } = await helperLogin();
    await submitApplication(token);
    expect((await upload(token, 'selfie', PNG).expect(409)).body.error.code).toBe('APPLICATION_UNDER_REVIEW');
    expect((await api().post('/helpers/apply').set(...bearer(token)).send(application()).expect(409)).body.error.code).toBe(
      'APPLICATION_UNDER_REVIEW',
    );
  });
});

describe('admin verification queue', () => {
  it('is for admins only', async () => {
    const { token } = await helperLogin();
    await api().get('/admin/helpers').set(...bearer(token)).expect(403);
    await api().get('/admin/helpers').expect(401);
  });

  it('lists applications under review, oldest first', async () => {
    const first = await helperLogin('+919811100011');
    await submitApplication(first.token, { name: 'First Applicant' });
    const second = await helperLogin('+919811100012');
    await submitApplication(second.token, { name: 'Second Applicant' });
    await helperLogin('+919811100013'); // not applied

    const { cookie } = await adminLogin();
    const queue = await admin(cookie).get('/admin/helpers').expect(200);
    expect(queue.body).toMatchObject({ total: 2, page: 1, limit: 50 });
    expect(queue.body.items.map((h) => h.name)).toEqual(['First Applicant', 'Second Applicant']);

    const notApplied = await admin(cookie).get('/admin/helpers?stage=not_applied').expect(200);
    expect(notApplied.body.items.map((h) => h.phone)).toEqual(['+919811100013']);
    await admin(cookie).get('/admin/helpers?stage=everyone').expect(400);
  });

  it('shows the application without storage keys', async () => {
    const { token, id } = await helperLogin();
    await submitApplication(token);
    const { cookie } = await adminLogin();
    const res = await admin(cookie).get(`/admin/helpers/${id}`).expect(200);
    expect(res.body.helper).toMatchObject({ idLast4: 'AB12', payoutUpi: 'ravi@okaxis', stage: 'under_review', documents: { selfie: { uploaded: true } } });
    expect(res.text).not.toContain('helpers/');
    await admin(cookie).get('/admin/helpers/not-an-id').expect(404);
    await admin(cookie).get('/admin/helpers/64b000000000000000000001').expect(404);
  });
});

describe('document links', () => {
  async function setup() {
    const helper = await helperLogin();
    await submitApplication(helper.token);
    const adminUser = await adminLogin();
    return { helper, adminUser };
  }

  it('gives admins a short-lived link and logs both the link and the view', async () => {
    const { helper, adminUser } = await setup();
    const blocked = await api().post(`/admin/helpers/${helper.id}/documents/selfie/view`).set('Cookie', adminUser.cookie).expect(403);
    expect(blocked.body.error.code).toBe('CSRF_CHECK_FAILED');

    const link = await admin(adminUser.cookie).post(`/admin/helpers/${helper.id}/documents/selfie/view`).expect(200);
    expect(link.headers['cache-control']).toBe('no-store');
    expect(link.body.url).toMatch(/^http:\/\/api\.test\/files\/[A-Za-z0-9_-]+\.[a-f0-9]{64}$/);
    expect(new Date(link.body.expiresAt).getTime() - ctx.clock.now().getTime()).toBe(300_000);

    const file = await api().get(new URL(link.body.url).pathname).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect(file.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(file.body, JPEG)).toBe(0);

    const logs = await DocumentAccessLog.find().sort({ createdAt: 1, _id: 1 }).lean();
    expect(logs.map((l) => [l.action, String(l.adminId), String(l.helperId), l.kind])).toEqual([
      ['link_issued', adminUser.id, helper.id, 'selfie'],
      ['file_opened', adminUser.id, helper.id, 'selfie'],
    ]);
  });

  it('expires links and refuses tampered ones', async () => {
    const { helper, adminUser } = await setup();
    const { body } = await admin(adminUser.cookie).post(`/admin/helpers/${helper.id}/documents/id_front/view`).expect(200);
    const pathname = new URL(body.url).pathname;

    const [payload, signature] = pathname.slice('/files/'.length).split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), e: 9_999_999_999 })).toString('base64url');
    expect((await api().get(`/files/${forged}.${signature}`).expect(403)).body.error.code).toBe('FILE_LINK_INVALID');
    await api().get('/files/garbage').expect(403);

    ctx.clock.advance(300);
    expect((await api().get(pathname).expect(410)).body.error.code).toBe('FILE_LINK_EXPIRED');
    expect(await DocumentAccessLog.countDocuments({ action: 'file_opened' })).toBe(0);
  });

  it('is for admins only, and only for uploaded documents', async () => {
    const { helper, adminUser } = await setup();
    await api().post(`/admin/helpers/${helper.id}/documents/selfie/view`).set(...bearer(helper.token)).expect(403);
    expect((await admin(adminUser.cookie).post(`/admin/helpers/${helper.id}/documents/id_back/view`).expect(404)).body.error.code).toBe(
      'DOCUMENT_NOT_FOUND',
    );
  });

  it('keeps the access log append-only', async () => {
    const { helper, adminUser } = await setup();
    await admin(adminUser.cookie).post(`/admin/helpers/${helper.id}/documents/selfie/view`).expect(200);
    await expect(DocumentAccessLog.updateOne({}, { $set: { kind: 'id_back' } })).rejects.toThrow(/append-only/);
    await expect(DocumentAccessLog.deleteMany({})).rejects.toThrow(/append-only/);
    expect(await DocumentAccessLog.countDocuments()).toBe(1);
  });

  it('never writes signed tokens, access tokens or OTPs to the logs', async () => {
    const capture = createLogCapture();
    ctx = buildTestApp({ logger: capture.logger });
    const { helper, adminUser } = await setup();
    const { body } = await admin(adminUser.cookie).post(`/admin/helpers/${helper.id}/documents/selfie/view`).expect(200);
    const pathname = new URL(body.url).pathname;
    const token = pathname.slice('/files/'.length);

    await api().get(pathname).expect(200);
    await api().get(`${pathname}x`).expect(403);
    await api().get(`${pathname}?download=1`).expect(200);
    ctx.clock.advance(300);
    await api().get(pathname).expect(410);

    await expect.poll(() => capture.lines.filter((l) => l.includes('/files/')).length).toBe(4);
    const text = capture.text();
    const [payload, signature] = token.split('.');
    expect(text).not.toContain(payload);
    expect(text).not.toContain(signature);
    expect(text).toContain('"url":"/files/[redacted]"');
    expect(text).not.toContain(helper.token);
    expect(text).not.toContain(adminUser.cookie.split('=')[1]);
    for (const { code } of ctx.sms.sent) expect(text).not.toContain(`"${code}"`);
  });
});

describe('approving and rejecting', () => {
  async function applied() {
    const helper = await helperLogin();
    await api().post('/me/devices').set(...bearer(helper.token)).send({ token: 'fcm-token-helper-1', platform: 'android' }).expect(204);
    await submitApplication(helper.token);
    const adminUser = await adminLogin();
    return { helper, adminUser };
  }

  it('activates the helper and sends the email and push', async () => {
    const { helper, adminUser } = await applied();
    const res = await admin(adminUser.cookie).post(`/admin/helpers/${helper.id}/verify`).send({ decision: 'verified' }).expect(200);
    expect(res.body.helper).toMatchObject({ stage: 'verified', verifiedBy: adminUser.id });

    expect(ctx.email.sent).toEqual([expect.objectContaining({ to: 'ravi@example.com', subject: "You're verified: welcome to Antmigo" })]);
    expect(ctx.push.sent).toEqual([expect.objectContaining({ tokens: ['fcm-token-helper-1'], data: { type: 'helper_verified' } })]);

    const status = await api().get('/helpers/me/application').set(...bearer(helper.token)).expect(200);
    expect(status.body.application.stage).toBe('verified');

    const again = await admin(adminUser.cookie).post(`/admin/helpers/${helper.id}/verify`).send({ decision: 'rejected', reason: 'Changed my mind' }).expect(409);
    expect(again.body.error.code).toBe('NOT_AWAITING_REVIEW');
    await upload(helper.token, 'selfie', PNG).expect(409);
  });

  it('rejects with a reason the helper can see, and lets them apply again', async () => {
    const { helper, adminUser } = await applied();
    await admin(adminUser.cookie).post(`/admin/helpers/${helper.id}/verify`).send({ decision: 'rejected' }).expect(400);
    await admin(adminUser.cookie)
      .post(`/admin/helpers/${helper.id}/verify`)
      .send({ decision: 'rejected', reason: 'Selfie is too blurred' })
      .expect(200);
    expect(ctx.email.sent[0].text).toContain('Reason: Selfie is too blurred');
    expect(ctx.push.sent[0].data).toEqual({ type: 'helper_rejected' });

    const status = await api().get('/helpers/me/application').set(...bearer(helper.token)).expect(200);
    expect(status.body.application).toMatchObject({ stage: 'rejected', rejectionReason: 'Selfie is too blurred' });

    await upload(helper.token, 'selfie', PNG).expect(200);
    const reapply = await api().post('/helpers/apply').set(...bearer(helper.token)).send(application()).expect(201);
    expect(reapply.body.application).toMatchObject({ stage: 'under_review', rejectionReason: null });
    const stored = await Helper.findById(helper.id).lean();
    expect(stored.rejectionReason).toBeUndefined();
  });

  it('only decides applications under review', async () => {
    const helper = await helperLogin();
    const { cookie } = await adminLogin();
    expect((await admin(cookie).post(`/admin/helpers/${helper.id}/verify`).send({ decision: 'verified' }).expect(409)).body.error.code).toBe(
      'NOT_AWAITING_REVIEW',
    );
    await admin(cookie).post('/admin/helpers/64b000000000000000000001/verify').send({ decision: 'verified' }).expect(404);
  });

  it('keeps pending helpers out of verified-only routes', async () => {
    const { helper, adminUser } = await applied();
    const tokens = createTokenService({ jwtAccessSecret: TEST_ENV.JWT_ACCESS_SECRET, hashSecret: TEST_ENV.HASH_SECRET, clock: ctx.clock });
    const tasksApp = express();
    tasksApp.get('/tasks', requireAuth(tokens), requireVerifiedHelper, (_req, res) => res.json({ ok: true }));
    tasksApp.use(errorHandler({ isProduction: true }));

    const pending = await request(tasksApp).get('/tasks').set(...bearer(helper.token)).expect(403);
    expect(pending.body.error.code).toBe('HELPER_NOT_VERIFIED');
    await admin(adminUser.cookie).post(`/admin/helpers/${helper.id}/verify`).send({ decision: 'verified' }).expect(200);
    await request(tasksApp).get('/tasks').set(...bearer(helper.token)).expect(200);
  });
});

describe('deleting rejected applicants\' documents', () => {
  it('deletes them after the retention period, keeping newer uploads and other helpers', async () => {
    const rejected = await helperLogin('+919811100021');
    await submitApplication(rejected.token);
    const verified = await helperLogin('+919811100022');
    await submitApplication(verified.token);
    const { cookie } = await adminLogin();
    await admin(cookie).post(`/admin/helpers/${rejected.id}/verify`).send({ decision: 'rejected', reason: 'ID photo unreadable' }).expect(200);
    await admin(cookie).post(`/admin/helpers/${verified.id}/verify`).send({ decision: 'verified' }).expect(200);

    ctx.clock.advance(DAY);
    const again = await helperLogin('+919811100021'); // yesterday's access token has expired
    await upload(again.token, 'id_back', PNG, { idType: 'voter_id' }).expect(200); // new upload after rejection

    const onboarding = createOnboardingService({ ...ctx, logger: pino({ level: 'silent' }) });
    ctx.clock.advance(28 * DAY);
    expect(await onboarding.purgeRejectedDocuments()).toEqual({ helpers: 0, files: 0 });

    ctx.clock.advance(DAY); // 30 days after the rejection
    expect(await onboarding.purgeRejectedDocuments()).toEqual({ helpers: 1, files: 2 });
    expect(helperFiles(rejected.id)).toEqual([expect.stringMatching(/^id_back-/)]);
    expect(helperFiles(verified.id)).toHaveLength(2);

    const helper = await Helper.findById(rejected.id).lean();
    expect(helper.documents.selfie).toBeUndefined();
    expect(helper.documents.idBack).toBeDefined();
    expect(helper.documentsPurgedAt).toEqual(ctx.clock.now());
    expect(await onboarding.purgeRejectedDocuments()).toEqual({ helpers: 0, files: 0 });
  });
});
