// Builds the Express app from its dependencies, so tests can swap in fakes (clock, SMS, Google).
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { systemClock } from './lib/clock.js';
import { redactUrl } from './logger.js';
import { unauthorized } from './lib/errors.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { createLimiter, DEFAULT_RATE_LIMITS } from './middleware/rateLimits.js';
import { createAccountService } from './modules/auth/account.service.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createOtpService } from './modules/auth/otp.service.js';
import { createTokenService } from './modules/auth/token.service.js';
import { createDevicesRouter } from './modules/devices/devices.routes.js';
import { createAdminHelpersRouter } from './modules/helpers/adminHelpers.routes.js';
import { createFilesRouter } from './modules/helpers/files.routes.js';
import { createHelperRouter } from './modules/helpers/helper.routes.js';
import { createOnboardingService } from './modules/helpers/onboarding.service.js';

/**
 * @param {object} deps
 * @param {ReturnType<import('./config.js').loadConfig>} deps.config
 * @param {import('pino').Logger} deps.logger
 * @param {import('./providers/sms/index.js').SmsProvider} deps.sms
 * @param {import('./providers/google/index.js').GoogleVerifier} deps.googleVerifier
 * @param {import('./providers/storage/index.js').StorageProvider} deps.storage
 * @param {import('./providers/email/index.js').EmailProvider} deps.email
 * @param {import('./providers/push/index.js').PushProvider} deps.push
 * @param {import('./lib/clock.js').Clock} [deps.clock]
 * @param {typeof DEFAULT_RATE_LIMITS} [deps.rateLimits]
 */
export function createApp({
  config,
  logger,
  sms,
  googleVerifier,
  storage,
  email,
  push,
  clock = systemClock,
  rateLimits = DEFAULT_RATE_LIMITS,
}) {
  const tokenService = createTokenService({ jwtAccessSecret: config.jwtAccessSecret, hashSecret: config.hashSecret, clock });
  const otpService = createOtpService({ hashSecret: config.hashSecret, clock, sms });
  const accountService = createAccountService({ clock });
  const onboarding = createOnboardingService({ config, clock, storage, email, push, logger });
  const authenticate = requireAuth(tokenService);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(
    pinoHttp({
      logger,
      // Log method, path and status only: never headers, bodies or query strings, which can carry
      // tokens and OTPs. Signed file tokens in the path are redacted too.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: redactUrl(req.raw?.originalUrl ?? req.url) }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      autoLogging: { ignore: (req) => req.url === '/health' },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.json({ ok: true, db: mongoose.connection.readyState === 1 ? 'up' : 'down' });
  });

  app.get('/public/config', (_req, res) => {
    res.json({
      helperSignupOpen: config.helperSignupOpen,
      allowedIdTypes: config.allowedIdTypes,
      rejectedDocsRetentionDays: config.rejectedDocsRetentionDays,
    });
  });

  app.use(createLimiter(rateLimits.api, 'RATE_LIMITED'));

  if (storage.openSigned) app.use('/files', createFilesRouter({ onboarding }));

  app.use('/auth', createAuthRouter({ config, otpService, tokenService, accountService, googleVerifier, rateLimits }));

  app.get('/me', authenticate, async (req, res) => {
    const { role, userId } = req.auth;
    const account = await accountService.findById(role, userId);
    if (!accountService.isUsable(role, account)) throw unauthorized('ACCOUNT_UNAVAILABLE', 'Please sign in again');
    res.json({ user: accountService.toPublic(role, account) });
  });

  app.use('/me/devices', authenticate, createDevicesRouter({ clock }));
  app.use('/helpers', authenticate, createHelperRouter({ onboarding }));
  app.use('/admin/helpers', authenticate, createAdminHelpersRouter({ onboarding }));

  app.use(notFoundHandler);
  app.use(errorHandler({ isProduction: config.isProduction }));

  return app;
}
