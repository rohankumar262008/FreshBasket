const { Notification } = require('../models/Notification');
const { NotificationReceipt } = require('../models/NotificationReceipt');
const { NotificationOutbox } = require('../models/NotificationOutbox');
const { ApiError } = require('../utils/ApiError');

/**
 * Creates an in-app notification, receipt (for USER), and NotificationOutbox record
 * inside the caller's MongoDB transaction so retries never duplicate records.
 */
async function createNotification({
  audienceType,
  targetRole = null,
  targetUserId = null,
  title,
  body,
  type = 'GENERAL',
  data = {},
  eventKey = undefined,
  createdByAdminId = null,
  session = null
}) {
  if (eventKey) {
    const existing = await Notification.findOne({ eventKey }).session(session || null);
    if (existing) {
      return existing;
    }
  }

  const [notif] = await Notification.create(
    [
      {
        audienceType,
        targetRole,
        targetUserId,
        title,
        body,
        type,
        data,
        eventKey,
        createdByAdminId
      }
    ],
    session ? { session } : {}
  );

  if (audienceType === 'USER' && targetUserId && targetRole) {
    await NotificationReceipt.create(
      [
        {
          notificationId: notif._id,
          recipientRole: targetRole,
          recipientId: targetUserId,
          isRead: false
        }
      ],
      session ? { session } : {}
    );
  }

  const outboxEventKey = eventKey ? `OUTBOX:${eventKey}` : `OUTBOX:NOTIF:${notif._id.toString()}`;
  await NotificationOutbox.create(
    [
      {
        notificationId: notif._id,
        eventKey: outboxEventKey,
        audienceType,
        targetRole,
        targetUserId,
        title,
        body,
        data,
        status: 'PENDING',
        nextRetryAt: new Date()
      }
    ],
    session ? { session } : {}
  );

  return notif;
}

function buildAudienceQuery({ userId, role, userCreatedAt }) {
  return {
    createdAt: { $gte: userCreatedAt || new Date(0) },
    $or: [
      { audienceType: 'USER', targetRole: role, targetUserId: userId },
      { audienceType: 'ROLE', targetRole: role },
      { audienceType: 'ALL' }
    ]
  };
}

async function listUserNotifications({ userId, role, userCreatedAt, page = 1, limit = 20 }) {
  const filter = buildAudienceQuery({ userId, role, userCreatedAt });
  const skip = (page - 1) * limit;

  const [notifications, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(filter)
  ]);

  const notifIds = notifications.map((n) => n._id);
  const receipts = await NotificationReceipt.find({
    notificationId: { $in: notifIds },
    recipientRole: role,
    recipientId: userId
  });
  const receiptMap = new Map(receipts.map((r) => [r.notificationId.toString(), r]));

  // Compute personal unread count across all visible notifications
  const allVisibleIds = await Notification.find(filter).distinct('_id');
  const readCount = await NotificationReceipt.countDocuments({
    notificationId: { $in: allVisibleIds },
    recipientRole: role,
    recipientId: userId,
    isRead: true
  });

  return {
    items: notifications.map((n) => {
      const r = receiptMap.get(n._id.toString());
      return {
        id: n._id.toString(),
        title: n.title,
        body: n.body,
        type: n.type,
        data: n.data,
        isRead: r ? r.isRead : false,
        readAt: r ? r.readAt : null,
        createdAt: n.createdAt
      };
    }),
    unreadCount: Math.max(0, allVisibleIds.length - readCount),
    meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) }
  };
}

async function markNotificationRead({ notificationId, userId, role, userCreatedAt }) {
  const filter = {
    _id: notificationId,
    ...buildAudienceQuery({ userId, role, userCreatedAt })
  };
  const notif = await Notification.findOne(filter);
  if (!notif) {
    throw ApiError.notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
  }

  const now = new Date();
  const receipt = await NotificationReceipt.findOneAndUpdate(
    { notificationId: notif._id, recipientRole: role, recipientId: userId },
    { $set: { isRead: true, readAt: now } },
    { upsert: true, returnDocument: 'after' }
  );

  return {
    notificationId: notif._id.toString(),
    isRead: receipt.isRead,
    readAt: receipt.readAt
  };
}

async function markAllNotificationsRead({ userId, role, userCreatedAt }) {
  const filter = buildAudienceQuery({ userId, role, userCreatedAt });
  const visibleIds = await Notification.find(filter).distinct('_id');
  if (visibleIds.length === 0) {
    return { markedCount: 0 };
  }

  const now = new Date();
  await NotificationReceipt.bulkWrite(
    visibleIds.map((notifId) => ({
      updateOne: {
        filter: { notificationId: notifId, recipientRole: role, recipientId: userId },
        update: { $set: { isRead: true, readAt: now } },
        upsert: true
      }
    }))
  );

  return { markedCount: visibleIds.length };
}

module.exports = {
  createNotification,
  listUserNotifications,
  markNotificationRead,
  markAllNotificationsRead
};
