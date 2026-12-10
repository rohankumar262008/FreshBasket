const { DeliveryPartner } = require('../models/DeliveryPartner');
const { Order } = require('../models/Order');
const { Payment } = require('../models/Payment');
const { CodCollection } = require('../models/CodCollection');
const { DeliverySettlement } = require('../models/DeliverySettlement');
const { DeliveryPayout } = require('../models/DeliveryPayout');
const { runInTransaction } = require('../config/database');
const { createNotification } = require('./notification.service');
const {
  generateNumericOtp,
  hashDeliveryOtp,
  encryptDeliveryOtp,
  timingSafeEqualString
} = require('../utils/crypto');
const { ApiError } = require('../utils/ApiError');

function toDeliveryOrderDTO(order) {
  const safe = order.toSafeJSON();
  // Never expose deliveryVerification hashes or ciphertexts to delivery partners
  return {
    id: safe.id,
    orderNumber: safe.orderNumber,
    status: safe.status,
    assignmentStatus: safe.assignmentStatus,
    paymentMethod: safe.paymentMethod,
    paymentStatus: safe.paymentStatus,
    codAmountToCollectPaise:
      safe.paymentMethod === 'COD' && safe.paymentStatus !== 'PAID' ? safe.pricing.totalAmountPaise : 0,
    deliveryFeePayoutPaise: order.deliveryFeePayoutPaise,
    customer: {
      name: safe.shippingAddress.recipientName,
      phone: safe.shippingAddress.phone
    },
    shippingAddress: safe.shippingAddress,
    deliveryInstructions: safe.deliveryInstructions,
    items: safe.items,
    pricing: safe.pricing,
    deliveredAt: safe.deliveredAt,
    createdAt: safe.createdAt
  };
}

async function getProfile(partnerId) {
  const partner = await DeliveryPartner.findById(partnerId);
  if (!partner) {
    throw ApiError.notFound('Delivery partner not found', 'PARTNER_NOT_FOUND');
  }
  return {
    ...partner.toSafeJSON(),
    currentLocation: {
      lng: partner.currentLocation?.coordinates?.[0] ?? 0,
      lat: partner.currentLocation?.coordinates?.[1] ?? 0
    }
  };
}

async function setAvailability(partnerId, isAvailable) {
  const partner = await DeliveryPartner.findById(partnerId);
  if (!partner || !partner.isActive) {
    throw ApiError.notFound('Delivery partner not found', 'PARTNER_NOT_FOUND');
  }
  if (isAvailable && !partner.isVerified) {
    throw ApiError.forbidden('Partner must be verified by admin before going online', 'PARTNER_NOT_VERIFIED');
  }
  partner.isAvailable = isAvailable;
  await partner.save();
  return partner.toSafeJSON();
}

async function updateLocation(partnerId, { lat, lng }) {
  const partner = await DeliveryPartner.findOneAndUpdate(
    {
      _id: partnerId,
      isActive: true,
      $or: [{ isAvailable: true }, { activeDeliveriesCount: { $gt: 0 } }]
    },
    { $set: { currentLocation: { type: 'Point', coordinates: [lng, lat] } } },
    { returnDocument: 'after' }
  );
  if (!partner) {
    const existing = await DeliveryPartner.findById(partnerId);
    if (!existing) {
      throw ApiError.notFound('Delivery partner not found', 'PARTNER_NOT_FOUND');
    }
    throw ApiError.conflict(
      'Location updates are only accepted while online or on an active delivery',
      'LOCATION_COLLECTION_DISABLED'
    );
  }
  return { lat, lng };
}

async function registerFcmToken(partnerId, token) {
  const partner = await DeliveryPartner.findByIdAndUpdate(
    partnerId,
    { $addToSet: { fcmTokens: token } },
    { returnDocument: 'after' }
  );
  if (!partner) {
    throw ApiError.notFound('Delivery partner not found', 'PARTNER_NOT_FOUND');
  }
  if (partner.fcmTokens.length > 5) {
    await DeliveryPartner.updateOne(
      { _id: partnerId },
      { $set: { fcmTokens: partner.fcmTokens.slice(-5) } }
    );
  }
  return { registered: true };
}

async function unregisterFcmToken(partnerId, token) {
  const partner = await DeliveryPartner.findByIdAndUpdate(
    partnerId,
    { $pull: { fcmTokens: token } },
    { returnDocument: 'after' }
  );
  if (!partner) {
    throw ApiError.notFound('Delivery partner not found', 'PARTNER_NOT_FOUND');
  }
  return { unregistered: true };
}

async function listAssignedOrders(partnerId) {
  const orders = await Order.find({
    deliveryPartnerId: partnerId,
    status: { $in: ['ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] }
  }).sort({ updatedAt: -1 });

  return orders.map(toDeliveryOrderDTO);
}

async function getAssignedOrderDetail(partnerId, orderId) {
  const order = await Order.findOne({ _id: orderId, deliveryPartnerId: partnerId });
  if (!order) {
    throw ApiError.notFound('Assigned order not found', 'ORDER_NOT_FOUND');
  }
  return toDeliveryOrderDTO(order);
}

/**
 * Race-free accept/reject inside a MongoDB Replica-Set transaction.
 * Rejecting releases the partner's activeDeliveriesCount slot and returns order to PACKED.
 */
async function respondToAssignment(partnerId, orderId, { action, reason = '' }) {
  let updatedOrder;

  await runInTransaction(async (session) => {
    const now = new Date();
    const update =
      action === 'ACCEPT'
        ? {
            $set: { assignmentStatus: 'ACCEPTED', acceptedAt: now },
            $push: {
              statusHistory: {
                status: 'ASSIGNED',
                changedByRole: 'delivery_partner',
                changedById: partnerId.toString(),
                note: 'Delivery partner accepted assignment',
                timestamp: now
              }
            }
          }
        : {
            $set: {
              status: 'PACKED',
              assignmentStatus: 'REJECTED',
              deliveryPartnerId: null
            },
            $push: {
              statusHistory: {
                status: 'PACKED',
                changedByRole: 'delivery_partner',
                changedById: partnerId.toString(),
                note: `Delivery partner rejected assignment${reason ? `: ${reason}` : ''}`,
                timestamp: now
              }
            }
          };

    const claimed = await Order.findOneAndUpdate(
      {
        _id: orderId,
        deliveryPartnerId: partnerId,
        status: 'ASSIGNED',
        assignmentStatus: 'PENDING_ACCEPTANCE'
      },
      update,
      { session, returnDocument: 'after' }
    );

    if (!claimed) {
      throw ApiError.conflict(
        'Order assignment has already been processed or is no longer assigned to you',
        'ASSIGNMENT_ALREADY_PROCESSED'
      );
    }

    if (action === 'ACCEPT') {
      await createNotification({
        audienceType: 'USER',
        targetRole: 'customer',
        targetUserId: claimed.userId,
        title: `Partner Accepted Order ${claimed.orderNumber}`,
        body: 'Your delivery partner has accepted the assignment and is heading to the store.',
        type: 'ORDER_STATUS',
        data: { orderId: claimed._id.toString(), status: 'ASSIGNED' },
        eventKey: `ORDER:${claimed._id.toString()}:ACCEPTED:${partnerId.toString()}`,
        session
      });
    } else if (action === 'REJECT') {
      await DeliveryPartner.updateOne(
        { _id: partnerId, activeDeliveriesCount: { $gt: 0 } },
        { $inc: { activeDeliveriesCount: -1 } },
        { session }
      );
    }

    updatedOrder = claimed;
  });

  return toDeliveryOrderDTO(updatedOrder);
}

/**
 * Advances delivery status:
 * ASSIGNED (ACCEPTED) -> PICKED_UP -> OUT_FOR_DELIVERY (generates HKDF + AES-GCM OTP) -> DELIVERED (idempotent settlement + COD collection).
 */
async function updateDeliveryStatus(
  partnerId,
  orderId,
  { status, deliveryOtp = null, cashCollectedConfirmed = false },
  env
) {
  let updatedOrder;

  await runInTransaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, deliveryPartnerId: partnerId }, null, { session });
    if (!order) {
      throw ApiError.notFound('Assigned order not found', 'ORDER_NOT_FOUND');
    }

    // Idempotent return on repeated DELIVERED call
    if (status === 'DELIVERED' && order.status === 'DELIVERED') {
      updatedOrder = order;
      return;
    }

    const now = new Date();

    if (status === 'PICKED_UP') {
      if (order.status !== 'ASSIGNED' || order.assignmentStatus !== 'ACCEPTED') {
        throw ApiError.badRequest(
          'Order must be ASSIGNED and ACCEPTED before pickup',
          [],
          'INVALID_STATUS_TRANSITION'
        );
      }
      order.status = 'PICKED_UP';
      order.statusHistory.push({
        status: 'PICKED_UP',
        changedByRole: 'delivery_partner',
        changedById: partnerId.toString(),
        note: 'Order picked up from store',
        timestamp: now
      });
      await order.save({ session });

      await createNotification({
        audienceType: 'USER',
        targetRole: 'customer',
        targetUserId: order.userId,
        title: `Order ${order.orderNumber} Picked Up`,
        body: 'Your FreshBasket delivery partner has picked up your order.',
        type: 'ORDER_STATUS',
        data: { orderId: order._id.toString(), status: 'PICKED_UP' },
        eventKey: `ORDER:${order._id.toString()}:PICKED_UP`,
        session
      });
      updatedOrder = order;
      return;
    }

    if (status === 'OUT_FOR_DELIVERY') {
      if (order.status !== 'PICKED_UP') {
        throw ApiError.badRequest(
          'Order must be PICKED_UP before moving OUT_FOR_DELIVERY',
          [],
          'INVALID_STATUS_TRANSITION'
        );
      }

      const otp = generateNumericOtp(6);
      const otpHash = hashDeliveryOtp({
        orderId: order._id.toString(),
        otp,
        masterSecret: env.OTP_HASH_SECRET
      });
      const otpCiphertext = encryptDeliveryOtp({
        otp,
        masterSecret: env.OTP_HASH_SECRET
      });

      order.status = 'OUT_FOR_DELIVERY';
      order.deliveryVerification = {
        otpHash,
        otpCiphertext,
        expiresAt: new Date(now.getTime() + 4 * 60 * 60 * 1000),
        attempts: 0,
        maxAttempts: 5,
        lockedUntil: null,
        consumedAt: null,
        regenerationCount: 0,
        maxRegenerations: 3,
        lastRegeneratedAt: null
      };
      order.statusHistory.push({
        status: 'OUT_FOR_DELIVERY',
        changedByRole: 'delivery_partner',
        changedById: partnerId.toString(),
        note: 'Order is out for delivery',
        timestamp: now
      });
      await order.save({ session });

      await createNotification({
        audienceType: 'USER',
        targetRole: 'customer',
        targetUserId: order.userId,
        title: `Order ${order.orderNumber} Out for Delivery`,
        body: 'Your order is on the way! View your delivery OTP in the order details screen.',
        type: 'ORDER_STATUS',
        data: { orderId: order._id.toString(), status: 'OUT_FOR_DELIVERY' },
        eventKey: `ORDER:${order._id.toString()}:OUT_FOR_DELIVERY`,
        session
      });
      updatedOrder = order;
      return;
    }

    if (status === 'DELIVERED') {
      if (order.status !== 'OUT_FOR_DELIVERY') {
        throw ApiError.badRequest(
          'Order must be OUT_FOR_DELIVERY before completing delivery',
          [],
          'INVALID_STATUS_TRANSITION'
        );
      }

      const ver = order.deliveryVerification || {};
      if (!ver.otpHash || ver.consumedAt) {
        throw ApiError.unauthorized('Delivery OTP is missing or already used', 'INVALID_DELIVERY_OTP');
      }
      if (ver.expiresAt && ver.expiresAt <= now) {
        throw ApiError.unauthorized('Delivery OTP has expired; ask customer to regenerate', 'DELIVERY_OTP_EXPIRED');
      }
      if (ver.lockedUntil && ver.lockedUntil > now) {
        throw ApiError.tooManyRequests(
          'Too many invalid delivery OTP attempts. Please try again later or ask customer to regenerate.',
          'DELIVERY_OTP_LOCKED'
        );
      }
      if (!deliveryOtp) {
        throw ApiError.validation('deliveryOtp is required to complete delivery', [
          { field: 'deliveryOtp', message: '6-digit delivery OTP is required' }
        ]);
      }

      const submittedHash = hashDeliveryOtp({
        orderId: order._id.toString(),
        otp: deliveryOtp,
        masterSecret: env.OTP_HASH_SECRET
      });

      if (!timingSafeEqualString(submittedHash, ver.otpHash)) {
        // Persist failed attempt outside rollback so brute-force counter is preserved
        const nextAttempts = (ver.attempts || 0) + 1;
        const shouldLock = nextAttempts >= (ver.maxAttempts || 5);
        await Order.updateOne(
          { _id: order._id },
          {
            $inc: { 'deliveryVerification.attempts': 1 },
            ...(shouldLock
              ? { $set: { 'deliveryVerification.lockedUntil': new Date(Date.now() + 15 * 60 * 1000) } }
              : {})
          }
        );
        if (shouldLock) {
          throw ApiError.tooManyRequests(
            'Maximum delivery OTP attempts exceeded. Locked for 15 minutes.',
            'DELIVERY_OTP_LOCKED'
          );
        }
        throw ApiError.unauthorized('Invalid delivery OTP', 'INVALID_DELIVERY_OTP');
      }

      if (order.paymentMethod === 'COD' && cashCollectedConfirmed !== true) {
        throw ApiError.badRequest(
          'COD orders require cashCollectedConfirmed: true on delivery',
          [],
          'COD_CONFIRMATION_REQUIRED'
        );
      }

      // Single-use OTP invalidation + conditional DELIVERED transition
      const settledOrder = await Order.findOneAndUpdate(
        { _id: order._id, deliveryPartnerId: partnerId, status: 'OUT_FOR_DELIVERY' },
        {
          $set: {
            status: 'DELIVERED',
            deliveredAt: now,
            ...(order.paymentMethod === 'COD' ? { paymentStatus: 'PAID' } : {}),
            'deliveryVerification.consumedAt': now,
            'deliveryVerification.otpHash': null,
            'deliveryVerification.otpCiphertext': null
          },
          $push: {
            statusHistory: {
              status: 'DELIVERED',
              changedByRole: 'delivery_partner',
              changedById: partnerId.toString(),
              note:
                order.paymentMethod === 'COD'
                  ? 'Delivered with OTP verification and COD cash collected'
                  : 'Delivered with OTP verification',
              timestamp: now
            }
          }
        },
        { session, returnDocument: 'after' }
      );

      if (!settledOrder) {
        const current = await Order.findById(order._id, null, { session });
        if (current && current.status === 'DELIVERED') {
          updatedOrder = current;
          return;
        }
        throw ApiError.conflict('Concurrent order state change detected', 'CONFLICT');
      }

      const payoutPaise = order.deliveryFeePayoutPaise;
      const codPaise = order.paymentMethod === 'COD' ? order.pricing.totalAmountPaise : 0;

      // Idempotent unique settlement record per order (payoutStatus: PENDING_PAYOUT)
      await DeliverySettlement.create(
        [
          {
            orderId: order._id,
            settlementRef: `STL-${order.orderNumber}`,
            deliveryPartnerId: partnerId,
            payoutAmountPaise: payoutPaise,
            codCollectedPaise: codPaise,
            paymentMethod: order.paymentMethod,
            payoutStatus: 'PENDING_PAYOUT',
            settledAt: now
          }
        ],
        { session }
      );

      if (order.paymentMethod === 'COD') {
        const payment = await Payment.findOneAndUpdate(
          { orderId: order._id, method: 'COD', status: 'PENDING_COLLECTION' },
          {
            $set: {
              status: 'COLLECTED',
              collectedByPartnerId: partnerId,
              collectedAt: now,
              verifiedAt: now
            }
          },
          { session, returnDocument: 'after' }
        );

        await CodCollection.create(
          [
            {
              orderId: order._id,
              orderNumber: order.orderNumber,
              paymentId: payment._id,
              deliveryPartnerId: partnerId,
              amountPaise: codPaise,
              status: 'COLLECTED_BY_PARTNER',
              collectedAt: now
            }
          ],
          { session }
        );
      }

      await DeliveryPartner.updateOne(
        { _id: partnerId },
        {
          $inc: {
            completedDeliveries: 1,
            earningsTotalPaise: payoutPaise,
            pendingPayoutPaise: payoutPaise,
            codCashCollectedPaise: codPaise,
            codPendingDepositPaise: codPaise,
            activeDeliveriesCount: -1
          }
        },
        { session }
      );

      await createNotification({
        audienceType: 'USER',
        targetRole: 'customer',
        targetUserId: order.userId,
        title: `Order ${order.orderNumber} Delivered`,
        body: 'Thank you for shopping with FreshBasket!',
        type: 'ORDER_STATUS',
        data: { orderId: order._id.toString(), status: 'DELIVERED' },
        eventKey: `ORDER:${order._id.toString()}:DELIVERED`,
        session
      });

      updatedOrder = settledOrder;
    }
  });

  return toDeliveryOrderDTO(updatedOrder);
}

async function getDeliveryHistory(partnerId, { page = 1, limit = 20 } = {}) {
  const filter = { deliveryPartnerId: partnerId, status: 'DELIVERED' };
  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ deliveredAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments(filter)
  ]);

  return {
    items: orders.map(toDeliveryOrderDTO),
    meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) }
  };
}

async function getEarningsSummary(partnerId) {
  const partner = await DeliveryPartner.findById(partnerId);
  if (!partner) {
    throw ApiError.notFound('Delivery partner not found', 'PARTNER_NOT_FOUND');
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = new Date(startOfToday.getTime() - startOfToday.getDay() * 86400000);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [todayAgg, weekAgg, monthAgg, payouts] = await Promise.all([
    DeliverySettlement.aggregate([
      { $match: { deliveryPartnerId: partner._id, settledAt: { $gte: startOfToday } } },
      { $group: { _id: null, total: { $sum: '$payoutAmountPaise' } } }
    ]),
    DeliverySettlement.aggregate([
      { $match: { deliveryPartnerId: partner._id, settledAt: { $gte: startOfWeek } } },
      { $group: { _id: null, total: { $sum: '$payoutAmountPaise' } } }
    ]),
    DeliverySettlement.aggregate([
      { $match: { deliveryPartnerId: partner._id, settledAt: { $gte: startOfMonth } } },
      { $group: { _id: null, total: { $sum: '$payoutAmountPaise' } } }
    ]),
    DeliveryPayout.find({ deliveryPartnerId: partner._id }).sort({ paidAt: -1 }).limit(20)
  ]);

  return {
    earningsTotalPaise: partner.earningsTotalPaise,
    pendingPayoutPaise: partner.pendingPayoutPaise,
    paidOutTotalPaise: partner.paidOutTotalPaise,
    codCashCollectedPaise: partner.codCashCollectedPaise,
    codCashDepositedPaise: partner.codCashDepositedPaise,
    codPendingDepositPaise: partner.codPendingDepositPaise,
    completedDeliveries: partner.completedDeliveries,
    todayPaise: todayAgg[0]?.total || 0,
    weekPaise: weekAgg[0]?.total || 0,
    monthPaise: monthAgg[0]?.total || 0,
    recentPayouts: payouts.map((p) => p.toSafeJSON())
  };
}

module.exports = {
  getProfile,
  setAvailability,
  updateLocation,
  registerFcmToken,
  unregisterFcmToken,
  listAssignedOrders,
  getAssignedOrderDetail,
  respondToAssignment,
  updateDeliveryStatus,
  getDeliveryHistory,
  getEarningsSummary
};
