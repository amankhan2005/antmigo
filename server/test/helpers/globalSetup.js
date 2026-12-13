// One in-memory single-node replica set for the whole test run (transactions need a replica set).
// Each test file uses its own database on it.
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let replSet;

export async function setup() {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.MONGO_TEST_URI = replSet.getUri();
}

export async function teardown() {
  await replSet?.stop();
}
