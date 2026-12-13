// Reads and checks environment variables once at startup. Fails fast with a clear list of problems.
import { z } from 'zod';

const csv = z
  .string()
  .default('')
  .transform((value) => value.split(',').map((item) => item.trim()).filter(Boolean));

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
  })
  .superRefine((env, ctx) => {
    const problem = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (env.NODE_ENV === 'production') {
      if (env.SMS_PROVIDER === 'console') problem('SMS_PROVIDER', 'console SMS is not allowed in production');
      if (env.GOOGLE_VERIFIER === 'mock') problem('GOOGLE_VERIFIER', 'mock Google sign-in is not allowed in production');
      if (env.CORS_ORIGINS.length === 0) problem('CORS_ORIGINS', 'set the admin and website origins');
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
  });
}
