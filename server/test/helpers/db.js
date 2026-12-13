import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { connectDb, disconnectDb } from '../../src/db.js';
import '../../src/models/index.js';

/** Connect this test file to its own database, empty it after each test, drop it at the end. */
export function useTestDb() {
  beforeAll(async () => {
    await connectDb(process.env.MONGO_TEST_URI, { dbName: `test_${randomUUID().slice(0, 8)}` });
  });
  afterEach(async () => {
    await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });
}
