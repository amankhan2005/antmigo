import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { createLogger } from './logger.js';
import { createGoogleVerifierFromConfig } from './providers/google/index.js';
import { createEmailProvider } from './providers/email/index.js';
import { createPushProvider } from './providers/push/index.js';
import { createSmsProvider } from './providers/sms/index.js';
import { createStorageProvider } from './providers/storage/index.js';
import { systemClock } from './lib/clock.js';

const config = loadConfig();
const logger = createLogger(config);

await connectDb(config.mongodbUri);
logger.info('Connected to MongoDB');

const app = createApp({
  config,
  logger,
  sms: createSmsProvider(config),
  googleVerifier: createGoogleVerifierFromConfig(config),
  storage: createStorageProvider(config, systemClock),
  email: createEmailProvider(config),
  push: createPushProvider(config),
});

const server = app.listen(config.port, () => {
  logger.info(
    {
      port: config.port,
      env: config.env,
      sms: config.smsProvider,
      google: config.googleVerifier,
      storage: config.storageProvider,
      helperSignupOpen: config.helperSignupOpen,
    },
    'Antmigo API listening',
  );
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down');
  server.close();
  await disconnectDb();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
