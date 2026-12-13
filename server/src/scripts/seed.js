// Seeds local development data. Safe to run again: it upserts by phone or email.
// Service rates are added in Phase 3, when their model exists.
import { loadConfig } from '../config.js';
import { connectDb, disconnectDb } from '../db.js';
import { Admin, Customer, Helper } from '../models/index.js';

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
for (const customer of customers) {
  await Customer.updateOne({ phone: customer.phone }, { $set: { ...customer, phoneVerified: true } }, { upsert: true });
}

console.log('Seeded:');
console.log('  admin      1 (ADMIN_EMAIL)');
console.log(`  helpers    ${helpers.length} (2 verified, 1 pending)`);
console.log(`  customers  ${customers.length}`);
await disconnectDb();
