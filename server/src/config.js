// Reads and checks environment variables once at startup. Fails fast with a clear list of problems.
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ID_TYPE_VALUES } from '@antmigo/shared/constants';

const csv = z
  .string()
  .default('')
  .transform((value) => value.split(',').map((item) => item.trim()).filter(Boolean));

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const DEFAULT_UPLOADS_DIR = fileURLToPath(new URL('../uploads-private', import.meta.url));

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    HASH_SECRET: z.string().min(32, 'HASH_SECRET must be at least 32 characters'),
    CORS_ORIGINS: csv,
    /** Number of reverse proxies in front of the server (for correct client IPs in rate limits). */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    GOOGLE_CLIENT_IDS: csv,
    GOOGLE_VERIFIER: z.enum(['google', 'mock']).default('google'),
    SMS_PROVIDER: z.enum(['console']).default('console'),
    ADMIN_EMAIL: z.email().optional(),

    /** Off until legal sign-off on ID collection. While off, no new helper accounts or applications. */
    HELPER_SIGNUP_OPEN: bool,
    ALLOWED_ID_TYPES: z
      .string()
      .default(ID_TYPE_VALUES.join(','))
      .transform((value) => value.split(',').map((item) => item.trim()).filter(Boolean))
      .pipe(z.array(z.enum(ID_TYPE_VALUES)).min(1, 'allow at least one ID type')),
    REJECTED_DOCS_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),

    STORAGE_PROVIDER: z.enum(['local']).default('local'),
    UPLOADS_DIR: z.string().min(1).default(DEFAULT_UPLOADS_DIR),
    SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
    PUBLIC_API_URL: z.url().default('http://localhost:4000'),

    EMAIL_PROVIDER: z.enum(['console']).default('console'),
    EMAIL_FROM: z.string().min(3).default('Antmigo <no-reply@antmigo.in>'),
    PUSH_PROVIDER: z.enum(['console']).default('console'),
  })
  .superRefine((env, ctx) => {
    const problem = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (env.NODE_ENV === 'production') {
      if (env.SMS_PROVIDER === 'console') problem('SMS_PROVIDER', 'console SMS is not allowed in production');
      if (env.GOOGLE_VERIFIER === 'mock') problem('GOOGLE_VERIFIER', 'mock Google sign-in is not allowed in production');
      if (env.CORS_ORIGINS.length === 0) problem('CORS_ORIGINS', 'set the admin and website origins');
      if (env.STORAGE_PROVIDER === 'local') problem('STORAGE_PROVIDER', 'local storage is not allowed in production');
      if (env.EMAIL_PROVIDER === 'console') problem('EMAIL_PROVIDER', 'console email is not allowed in production');
      if (env.PUSH_PROVIDER === 'console') problem('PUSH_PROVIDER', 'console push is not allowed in production');
      if (!env.PUBLIC_API_URL.startsWith('https://')) problem('PUBLIC_API_URL', 'must be https in production');
    }
    if (env.GOOGLE_VERIFIER === 'google' && env.GOOGLE_CLIENT_IDS.length === 0) {
      problem('GOOGLE_CLIENT_IDS', 'required when GOOGLE_VERIFIER=google (or use mock in development)');
    }
  });

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function loadConfig(env = process.env) {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = result.data;
  return Object.freeze({
    env: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    mongodbUri: e.MONGODB_URI,
    jwtAccessSecret: e.JWT_ACCESS_SECRET,
    hashSecret: e.HASH_SECRET,
    corsOrigins: e.CORS_ORIGINS,
    trustProxy: e.TRUST_PROXY,
    googleClientIds: e.GOOGLE_CLIENT_IDS,
    googleVerifier: e.GOOGLE_VERIFIER,
    smsProvider: e.SMS_PROVIDER,
    adminEmail: e.ADMIN_EMAIL?.toLowerCase(),
    helperSignupOpen: e.HELPER_SIGNUP_OPEN,
    allowedIdTypes: Object.freeze(e.ALLOWED_ID_TYPES),
    rejectedDocsRetentionDays: e.REJECTED_DOCS_RETENTION_DAYS,
    storageProvider: e.STORAGE_PROVIDER,
    uploadsDir: e.UPLOADS_DIR,
    signedUrlTtlSeconds: e.SIGNED_URL_TTL_SECONDS,
    publicApiUrl: e.PUBLIC_API_URL.replace(/\/+$/, ''),
    emailProvider: e.EMAIL_PROVIDER,
    emailFrom: e.EMAIL_FROM,
    pushProvider: e.PUSH_PROVIDER,
  });
}
