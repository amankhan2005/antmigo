// Seeds local development data. Safe to run again: it upserts by phone or email.
// Service rates are added in Phase 3, when their model exists. Documents are 1×1 placeholder images.
import { randomUUID } from 'node:crypto';
import { DECLARATION, DOCUMENT_CONSENT } from '@antmigo/shared';
import { loadConfig } from '../config.js';
import { systemClock } from '../lib/clock.js';
import { connectDb, disconnectDb } from '../db.js';
import { Admin, Customer, Helper } from '../models/index.js';
import { createStorageProvider } from '../providers/storage/index.js';

// A real 1×1 PNG, so the admin panel can display the placeholder documents.
const PLACEHOLDER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const config = loadConfig();
if (config.isProduction) {
  console.error('Refusing to seed a production database.');
  process.exit(1);
}
if (!config.adminEmail) {
  console.error('Set ADMIN_EMAIL in server/.env to the Google account you will use for the admin panel.');
  process.exit(1);
}

const helpers = [
  { name: 'Ravi Kumar (seed)', phone: '+919000000101', verificationStatus: 'verified' },
  { name: 'Sunita Devi (seed)', phone: '+919000000102', verificationStatus: 'verified' },
  { name: 'Imran Shaikh (seed)', phone: '+919000000103', verificationStatus: 'pending' },
];
const customers = [
  { name: 'Priya Sharma (seed)', phone: '+919000000201' },
  { name: 'Arjun Mehta (seed)', phone: '+919000000202' },
];

await connectDb(config.mongodbUri);

await Admin.updateOne(
  { email: config.adminEmail },
  { $set: { active: true, role: 'owner' }, $setOnInsert: { name: 'Owner' } },
  { upsert: true },
);
for (const helper of helpers) {
  await Helper.updateOne({ phone: helper.phone }, { $set: { ...helper, phoneVerified: true } }, { upsert: true });
}
// Give the pending helper a submitted application with placeholder documents, so the
// verification queue has something to review. Fake data only.
const pending = await Helper.findOne({ phone: '+919000000103' }).lean();
if (!pending.appliedAt) {
  const storage = createStorageProvider(config, systemClock);
  const now = new Date();
  const documents = {};
  for (const [field, kind, idType] of [['selfie', 'selfie'], ['idFront', 'id_front', 'voter_id']]) {
    const key = `helpers/${pending._id}/${kind}-${randomUUID()}.png`;
    await storage.put(key, PLACEHOLDER_PNG, { contentType: 'image/png' });
    documents[field] = { key, contentType: 'image/png', size: PLACEHOLDER_PNG.length, uploadedAt: now, ...(idType && { idType }) };
  }
  await Helper.updateOne(
    { _id: pending._id },
    {
      $set: {
        email: 'imran.seed@example.com',
        address: { line: '4 Linking Road, Bandra West', city: 'Mumbai', pincode: '400050' },
        emergencyContact: { name: 'Farah Shaikh', relation: 'Sister', phone: '+919000000199' },
        payoutUpi: 'imran.seed@okicici',
        idType: 'voter_id',
        idLast4: '7Q21',
        documents,
        declarationAcceptedAt: now,
        declarationVersion: DECLARATION.version,
        consentAcceptedAt: now,
        consentVersion: DOCUMENT_CONSENT.version,
        appliedAt: now,
      },
    },
  );
}

for (const customer of customers) {
  await Customer.updateOne({ phone: customer.phone }, { $set: { ...customer, phoneVerified: true } }, { upsert: true });
}

console.log('Seeded:');
console.log('  admin      1 (ADMIN_EMAIL)');
console.log(`  helpers    ${helpers.length} (2 verified, 1 pending with a submitted application)`);
console.log(`  customers  ${customers.length}`);
await disconnectDb();
