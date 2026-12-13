// Builds the Express app from its dependencies, so tests can swap in fakes (clock, SMS, Google).
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { systemClock } from './lib/clock.js';
import { unauthorized } from './lib/errors.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { createLimiter, DEFAULT_RATE_LIMITS } from './middleware/rateLimits.js';
import { createAccountService } from './modules/auth/account.service.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createOtpService } from './modules/auth/otp.service.js';
import { createTokenService } from './modules/auth/token.service.js';

/**
 * @param {object} deps
 * @param {ReturnType<import('./config.js').loadConfig>} deps.config
 * @param {import('pino').Logger} deps.logger
 * @param {import('./providers/sms/index.js').SmsProvider} deps.sms
 * @param {import('./providers/google/index.js').GoogleVerifier} deps.googleVerifier
 * @param {import('./lib/clock.js').Clock} [deps.clock]
 * @param {typeof DEFAULT_RATE_LIMITS} [deps.rateLimits]
 */
export function createApp({ config, logger, sms, googleVerifier, clock = systemClock, rateLimits = DEFAULT_RATE_LIMITS }) {
  const tokenService = createTokenService({ jwtAccessSecret: config.jwtAccessSecret, hashSecret: config.hashSecret, clock });
  const otpService = createOtpService({ hashSecret: config.hashSecret, clock, sms });
  const accountService = createAccountService({ clock });
  const authenticate = requireAuth(tokenService);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(
    pinoHttp({
      logger,
      // Log method, path and status only: never headers or bodies, which can carry tokens and OTPs.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url }),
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

  app.use(createLimiter(rateLimits.api, 'RATE_LIMITED'));

  app.use('/auth', createAuthRouter({ config, otpService, tokenService, accountService, googleVerifier, rateLimits }));

  app.get('/me', authenticate, async (req, res) => {
    const { role, userId } = req.auth;
    const account = await accountService.findById(role, userId);
    if (!accountService.isUsable(role, account)) throw unauthorized('ACCOUNT_UNAVAILABLE', 'Please sign in again');
    res.json({ user: accountService.toPublic(role, account) });
  });

  app.use(notFoundHandler);
  app.use(errorHandler({ isProduction: config.isProduction }));

  return app;
}
