const { loadEnv } = require('../config/env');
const { connectDatabase, disconnectDatabase } = require('../config/database');
const { logger } = require('../config/logger');
const { Admin } = require('../models/Admin');
const { StoreSettings } = require('../models/StoreSettings');
const { hashPassword } = require('../utils/crypto');

/**
 * Idempotently seeds default StoreSettings and the initial Admin account (if env vars are provided).
 */
async function seedInitialData({ adminEmail, adminPassword, adminName = 'Platform Admin', bcryptCost = 12 } = {}) {
  await StoreSettings.findOneAndUpdate(
    { singletonKey: 'DEFAULT' },
    { $setOnInsert: { singletonKey: 'DEFAULT' } },
    { upsert: true, returnDocument: 'after' }
  );

  let adminCreated = false;
  if (adminEmail && adminPassword) {
    const normalizedEmail = adminEmail.trim().toLowerCase();
    const existing = await Admin.findOne({ email: normalizedEmail });
    if (!existing) {
      const passwordHash = await hashPassword(adminPassword, bcryptCost);
      await Admin.create({
        name: adminName,
        email: normalizedEmail,
        passwordHash,
        role: 'super_admin',
        isActive: true
      });
      adminCreated = true;
    }
  }

  return { storeSettingsReady: true, adminCreated };
}

async function runCliSeed() {
  const env = loadEnv();
  const adminEmail = process.env.SEED_ADMIN_EMAIL;
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  const adminName = process.env.SEED_ADMIN_NAME || 'FreshBasket Super Admin';

  if (!adminEmail || !adminPassword) {
    throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in your environment before running seed.');
  }

  await connectDatabase(env.MONGODB_URI, { requireReplicaSet: env.REQUIRE_REPLICA_SET });
  try {
    const result = await seedInitialData({ adminEmail, adminPassword, adminName });
    logger.info('Initial seed completed', result);
  } finally {
    await disconnectDatabase();
  }
}

if (require.main === module) {
  runCliSeed().catch((err) => {
    logger.error('Seed failed', { error: err });
    process.exit(1);
  });
}

module.exports = { seedInitialData };
