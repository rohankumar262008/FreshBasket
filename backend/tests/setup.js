const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { resetEnvCache } = require('../src/config/env');

let replSet;

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test_jwt_access_secret_minimum_32_characters_long';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test_jwt_refresh_secret_minimum_32_characters_long';
process.env.OTP_HASH_SECRET = process.env.OTP_HASH_SECRET || 'test_otp_hash_secret_minimum_32_characters_long';
process.env.COOKIE_SECURE = 'false';
process.env.OTP_MODE = 'console';
process.env.REQUIRE_REPLICA_SET = 'true';

beforeAll(async () => {
  resetEnvCache();
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' }
  });
  const uri = replSet.getUri();
  process.env.MONGODB_URI = uri;
  await connectDatabase(uri, { requireReplicaSet: true });
});

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) {
    await replSet.stop();
  }
});
