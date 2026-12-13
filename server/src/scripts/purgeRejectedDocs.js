// Deletes documents of helpers rejected more than REJECTED_DOCS_RETENTION_DAYS ago.
// Run by hand for now (npm run purge:rejected-docs); it gets a daily schedule in Phase 10.
import { loadConfig } from '../config.js';
import { systemClock } from '../lib/clock.js';
import { connectDb, disconnectDb } from '../db.js';
import { createLogger } from '../logger.js';
import { createOnboardingService } from '../modules/helpers/onboarding.service.js';
import { createEmailProvider } from '../providers/email/index.js';
import { createPushProvider } from '../providers/push/index.js';
import { createStorageProvider } from '../providers/storage/index.js';

const config = loadConfig();
const logger = createLogger(config);
await connectDb(config.mongodbUri);

const onboarding = createOnboardingService({
  config,
  clock: systemClock,
  storage: createStorageProvider(config, systemClock),
  email: createEmailProvider(config),
  push: createPushProvider(config),
  logger,
});
const result = await onboarding.purgeRejectedDocuments();
logger.info({ ...result, retentionDays: config.rejectedDocsRetentionDays }, 'Purged rejected applicants\' documents');
await disconnectDb();
