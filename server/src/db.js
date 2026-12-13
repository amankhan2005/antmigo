import mongoose from 'mongoose';

/**
 * Connect to MongoDB and make sure it is a replica set, because payments need transactions.
 *
 * @param {string} uri
 * @param {{ dbName?: string }} [options]
 */
export async function connectDb(uri, { dbName } = {}) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 10_000 });

  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    await mongoose.disconnect();
    throw new Error('MongoDB is not a replica set; transactions will fail. Run `npm run db:up` or use Atlas.');
  }

  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
