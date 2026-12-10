const { NotificationOutbox } = require('../models/NotificationOutbox');
const { User } = require('../models/User');
const { DeliveryPartner } = require('../models/DeliveryPartner');
const fcmProvider = require('../integrations/fcmProvider');

const BACKOFF_MS = [5000, 15000, 45000, 135000, 300000];
const LEASE_MS = 60000;

async function resolveTargetTokens(outbox) {
  const tokens = [];
  if (outbox.audienceType === 'USER' && outbox.targetUserId) {
    if (outbox.targetRole === 'customer') {
      const user = await User.findById(outbox.targetUserId).select('fcmTokens isActive');
      if (user && user.isActive && Array.isArray(user.fcmTokens)) {
        tokens.push(...user.fcmTokens);
      }
    } else if (outbox.targetRole === 'delivery_partner') {
      const partner = await DeliveryPartner.findById(outbox.targetUserId).select('fcmTokens isActive');
      if (partner && partner.isActive && Array.isArray(partner.fcmTokens)) {
        tokens.push(...partner.fcmTokens);
      }
    }
  } else if (outbox.audienceType === 'ROLE' || outbox.audienceType === 'ALL') {
    if (outbox.targetRole === 'customer' || outbox.audienceType === 'ALL') {
      const users = await User.find({ isActive: true, fcmTokens: { $exists: true, $ne: [] } }).select('fcmTokens');
      users.forEach((u) => tokens.push(...(u.fcmTokens || [])));
    }
    if (outbox.targetRole === 'delivery_partner' || outbox.audienceType === 'ALL') {
      const partners = await DeliveryPartner.find({
        isActive: true,
        fcmTokens: { $exists: true, $ne: [] }
      }).select('fcmTokens');
      partners.forEach((p) => tokens.push(...(p.fcmTokens || [])));
    }
  }
  return [...new Set(tokens.filter(Boolean))];
}

async function pruneInvalidTokens(invalidTokens) {
  if (!invalidTokens || invalidTokens.length === 0) return;
  await Promise.all([
    User.updateMany({ fcmTokens: { $in: invalidTokens } }, { $pull: { fcmTokens: { $in: invalidTokens } } }),
    DeliveryPartner.updateMany(
      { fcmTokens: { $in: invalidTokens } },
      { $pull: { fcmTokens: { $in: invalidTokens } } }
    )
  ]);
}

/**
 * Processes due NotificationOutbox records completely outside MongoDB transactions.
 * At-least-once semantics: crashed PROCESSING leases are reclaimed once leaseExpiresAt passes.
 */
async function processOutboxBatch({ env, limit = 20 } = {}) {
  let processed = 0;
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < limit; i += 1) {
    const now = new Date();
    const job = await NotificationOutbox.findOneAndUpdate(
      {
        $or: [
          { status: { $in: ['PENDING', 'FAILED'] }, nextRetryAt: { $lte: now } },
          { status: 'PROCESSING', leaseExpiresAt: { $lte: now } }
        ]
      },
      {
        $set: {
          status: 'PROCESSING',
          leaseExpiresAt: new Date(now.getTime() + LEASE_MS)
        },
        $inc: { attempts: 1 }
      },
      { sort: { nextRetryAt: 1 }, returnDocument: 'after' }
    );

    if (!job) break;
    processed += 1;

    try {
      const tokens = await resolveTargetTokens(job);
      const result = await fcmProvider.sendMulticast({
        tokens,
        title: job.title,
        body: job.body,
        data: {
          ...(job.data || {}),
          notificationId: job.notificationId.toString()
        },
        env
      });

      if (result.invalidTokens.length > 0) {
        await pruneInvalidTokens(result.invalidTokens);
      }

      if (result.retryable) {
        throw new Error('Transient FCM delivery failure');
      }

      await NotificationOutbox.updateOne(
        { _id: job._id },
        {
          $set: {
            status: 'SENT',
            sentAt: new Date(),
            leaseExpiresAt: null,
            lastError: ''
          }
        }
      );
      sent += 1;
    } catch (err) {
      failed += 1;
      const exhausted = job.attempts >= job.maxAttempts;
      const delay = BACKOFF_MS[Math.min(job.attempts - 1, BACKOFF_MS.length - 1)];
      await NotificationOutbox.updateOne(
        { _id: job._id },
        {
          $set: {
            status: exhausted ? 'DEAD_LETTER' : 'FAILED',
            nextRetryAt: exhausted ? null : new Date(Date.now() + delay),
            leaseExpiresAt: null,
            lastError: String(err?.message || 'FCM dispatch failed').slice(0, 300)
          }
        }
      );
    }
  }

  return { processed, sent, failed };
}

module.exports = {
  processOutboxBatch
};
