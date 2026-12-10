const { DeliveryPartner } = require('../models/DeliveryPartner');
const { Order } = require('../models/Order');
const { CodCollection } = require('../models/CodCollection');
const { CodDeposit } = require('../models/CodDeposit');
const { DeliverySettlement } = require('../models/DeliverySettlement');
const { DeliveryPayout } = require('../models/DeliveryPayout');
const { runInTransaction } = require('../config/database');
const { ApiError } = require('../utils/ApiError');
const { hashPassword, normalizePhone } = require('../utils/crypto');
const { recordAuditLog } = require('./audit.service');
const { createNotification } = require('./notification.service');

const ADMIN_ORDER_TRANSITIONS = {
  PLACED: ['CONFIRMED'],
  CONFIRMED: ['PACKED']
};

async function listDeliveryPartners({ isAvailable, isActive, isVerified, page = 1, limit = 20 }) {
  const filter = {};
  if (isAvailable !== undefined) filter.isAvailable = isAvailable === 'true';
  if (isActive !== undefined) filter.isActive = isActive === 'true';
  if (isVerified !== undefined) filter.isVerified = isVerified === 'true';

  const skip = (page - 1) * limit;
  const [partners, total] = await Promise.all([
    DeliveryPartner.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    DeliveryPartner.countDocuments(filter)
  ]);

  return {
    partners: partners.map((partner) => partner.toSafeJSON()),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 }
  };
}

async function createDeliveryPartner({ payload, adminId, req }) {
  const phone = normalizePhone(payload.phone);
  const existing = await DeliveryPartner.findOne({ phone });
  if (existing) {
    throw ApiError.conflict('Delivery partner with this phone number already exists', 'PHONE_ALREADY_REGISTERED');
  }

  const passwordHash = await hashPassword(payload.password);

  const partner = await runInTransaction(async (session) => {
    const [created] = await DeliveryPartner.create(
      [
        {
          name: payload.name,
          phone,
          passwordHash,
          vehicleType: payload.vehicleType || 'BIKE',
          vehicleNumber: payload.vehicleNumber || '',
          maxActiveDeliveries: payload.maxActiveDeliveries ?? 3,
          isVerified: payload.isVerified ?? true,
          isActive: payload.isActive ?? true
        }
      ],
      { session }
    );

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'DELIVERY_PARTNER_CREATED',
      resourceType: 'DeliveryPartner',
      resourceId: created._id,
      afterState: created.toSafeJSON(),
      req,
      session
    });

    return created;
  });

  return partner.toSafeJSON();
}

async function updateDeliveryPartner({ partnerId, payload, adminId, req }) {
  const updated = await runInTransaction(async (session) => {
    const partner = await DeliveryPartner.findById(partnerId).session(session);
    if (!partner) {
      throw ApiError.notFound('Delivery partner not found', 'DELIVERY_PARTNER_NOT_FOUND');
    }

    const beforeState = partner.toSafeJSON();

    if (payload.name !== undefined) partner.name = payload.name;
    if (payload.vehicleType !== undefined) partner.vehicleType = payload.vehicleType;
    if (payload.vehicleNumber !== undefined) partner.vehicleNumber = payload.vehicleNumber;
    if (payload.maxActiveDeliveries !== undefined) {
      if (payload.maxActiveDeliveries < partner.activeDeliveriesCount) {
        throw ApiError.conflict(
          `Cannot set maxActiveDeliveries (${payload.maxActiveDeliveries}) below active deliveries count (${partner.activeDeliveriesCount})`,
          'ACTIVE_DELIVERIES_EXCEED_LIMIT'
        );
      }
      partner.maxActiveDeliveries = payload.maxActiveDeliveries;
    }
    if (payload.isVerified !== undefined) partner.isVerified = payload.isVerified;
    if (payload.isActive !== undefined) partner.isActive = payload.isActive;

    await partner.save({ session });

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'DELIVERY_PARTNER_UPDATED',
      resourceType: 'DeliveryPartner',
      resourceId: partner._id,
      beforeState,
      afterState: partner.toSafeJSON(),
      req,
      session
    });

    return partner;
  });

  return updated.toSafeJSON();
}

async function listAdminOrders({ status, page = 1, limit = 20 }) {
  const filter = {};
  if (status) filter.status = status;

  const skip = (page - 1) * limit;
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments(filter)
  ]);

  return {
    orders: orders.map((order) => order.toSafeJSON()),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 }
  };
}

async function getAdminOrderDetail(orderId) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }

  let partnerSummary = null;
  if (order.deliveryPartnerId) {
    const partner = await DeliveryPartner.findById(order.deliveryPartnerId);
    if (partner) {
      partnerSummary = partner.toSafeJSON();
    }
  }

  return {
    ...order.toSafeJSON(),
    deliveryPartner: partnerSummary
  };
}

async function updateAdminOrderStatus({ orderId, status, note = '', adminId, req }) {
  const updated = await runInTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    const allowed = ADMIN_ORDER_TRANSITIONS[order.status] || [];
    if (!allowed.includes(status)) {
      throw ApiError.conflict(
        `Cannot transition order from ${order.status} to ${status}`,
        'INVALID_ORDER_TRANSITION'
      );
    }

    const beforeStatus = order.status;
    order.status = status;
    order.statusHistory.push({
      status,
      changedByRole: 'admin',
      changedById: adminId,
      note: note || `Order marked ${status} by admin`
    });

    await order.save({ session });

    await createNotification({
      audienceType: 'USER',
      targetRole: 'customer',
      targetUserId: order.userId,
      title: `Order ${order.orderNumber} ${status}`,
      body: `Your order ${order.orderNumber} is now ${status.toLowerCase()}.`,
      type: 'ORDER_STATUS',
      data: { orderId: order._id.toString(), orderNumber: order.orderNumber, status },
      eventKey: `ORDER:${order._id.toString()}:STATUS:${status}`,
      createdByAdminId: adminId,
      session
    });

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'ORDER_STATUS_UPDATED',
      resourceType: 'Order',
      resourceId: order._id,
      beforeState: { status: beforeStatus },
      afterState: { status },
      req,
      reason: note,
      session
    });

    return order;
  });

  return updated.toSafeJSON();
}

async function assignOrderToPartner({ orderId, deliveryPartnerId, note = '', adminId, req }) {
  const result = await runInTransaction(async (session) => {
    const order = await Order.findOneAndUpdate(
      {
        _id: orderId,
        status: { $in: ['CONFIRMED', 'PACKED'] },
        deliveryPartnerId: null
      },
      {
        $set: {
          status: 'ASSIGNED',
          assignmentStatus: 'PENDING_ACCEPTANCE',
          deliveryPartnerId,
          assignedAt: new Date()
        },
        $push: {
          statusHistory: {
            status: 'ASSIGNED',
            changedByRole: 'admin',
            changedById: adminId,
            note: note || 'Order assigned to delivery partner'
          }
        }
      },
      { new: true, session }
    );

    if (!order) {
      const existingOrder = await Order.findById(orderId).session(session);
      if (!existingOrder) {
        throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
      }
      if (existingOrder.deliveryPartnerId) {
        throw ApiError.conflict('Order is already assigned to a delivery partner', 'ORDER_ALREADY_ASSIGNED');
      }
      throw ApiError.conflict(
        `Order in status ${existingOrder.status} cannot be assigned`,
        'ORDER_NOT_ASSIGNABLE'
      );
    }

    const partner = await DeliveryPartner.findOneAndUpdate(
      {
        _id: deliveryPartnerId,
        isActive: true,
        isVerified: true,
        isAvailable: true,
        $expr: { $lt: ['$activeDeliveriesCount', '$maxActiveDeliveries'] }
      },
      { $inc: { activeDeliveriesCount: 1 } },
      { new: true, session }
    );

    if (!partner) {
      const existingPartner = await DeliveryPartner.findById(deliveryPartnerId).session(session);
      if (!existingPartner) {
        throw ApiError.notFound('Delivery partner not found', 'DELIVERY_PARTNER_NOT_FOUND');
      }
      if (!existingPartner.isActive || !existingPartner.isVerified || !existingPartner.isAvailable) {
        throw ApiError.conflict(
          'Delivery partner is not active, verified, and available for dispatch',
          'DELIVERY_PARTNER_UNAVAILABLE'
        );
      }
      throw ApiError.conflict(
        'Delivery partner has reached maximum active deliveries capacity',
        'PARTNER_CAPACITY_EXCEEDED'
      );
    }

    await Promise.all([
      createNotification({
        audienceType: 'USER',
        targetRole: 'delivery_partner',
        targetUserId: partner._id,
        title: `New Assignment: ${order.orderNumber}`,
        body: `You have been assigned order ${order.orderNumber}. Please accept or reject.`,
        type: 'DELIVERY_ASSIGNMENT',
        data: { orderId: order._id.toString(), orderNumber: order.orderNumber },
        eventKey: `ORDER:${order._id.toString()}:ASSIGNED_PARTNER:${partner._id.toString()}`,
        createdByAdminId: adminId,
        session
      }),
      createNotification({
        audienceType: 'USER',
        targetRole: 'customer',
        targetUserId: order.userId,
        title: `Delivery Partner Assigned`,
        body: `${partner.name} has been assigned to deliver your order ${order.orderNumber}.`,
        type: 'ORDER_STATUS',
        data: { orderId: order._id.toString(), orderNumber: order.orderNumber, status: 'ASSIGNED' },
        eventKey: `ORDER:${order._id.toString()}:ASSIGNED_CUSTOMER:${partner._id.toString()}`,
        createdByAdminId: adminId,
        session
      }),
      recordAuditLog({
        actorRole: 'admin',
        actorId: adminId,
        action: 'ORDER_ASSIGNED_TO_PARTNER',
        resourceType: 'Order',
        resourceId: order._id,
        afterState: {
          status: 'ASSIGNED',
          deliveryPartnerId: partner._id.toString(),
          activeDeliveriesCount: partner.activeDeliveriesCount
        },
        req,
        reason: note,
        session
      })
    ]);

    return { order, partner };
  });

  return {
    order: result.order.toSafeJSON(),
    deliveryPartner: result.partner.toSafeJSON()
  };
}

async function getPartnerCodSummary(partnerId) {
  const partner = await DeliveryPartner.findById(partnerId);
  if (!partner) {
    throw ApiError.notFound('Delivery partner not found', 'DELIVERY_PARTNER_NOT_FOUND');
  }

  const [pendingCollections, deposits] = await Promise.all([
    CodCollection.find({ deliveryPartnerId: partnerId, status: 'COLLECTED_BY_PARTNER' }).sort({
      collectedAt: 1
    }),
    CodDeposit.find({ deliveryPartnerId: partnerId }).sort({ depositedAt: -1 }).limit(50)
  ]);

  return {
    partner: partner.toSafeJSON(),
    summary: {
      codCashCollectedPaise: partner.codCashCollectedPaise,
      codCashDepositedPaise: partner.codCashDepositedPaise,
      codPendingDepositPaise: partner.codPendingDepositPaise
    },
    pendingCollections: pendingCollections.map((c) => c.toSafeJSON()),
    deposits: deposits.map((d) => d.toSafeJSON())
  };
}

async function recordCodDeposit({ partnerId, payload, adminId, req }) {
  const uniqueCollectionIds = [...new Set(payload.collectionIds)];

  const result = await runInTransaction(async (session) => {
    if (payload.idempotencyKey) {
      const existingDeposit = await CodDeposit.findOne({
        deliveryPartnerId: partnerId,
        idempotencyKey: payload.idempotencyKey
      }).session(session);
      if (existingDeposit) {
        const partner = await DeliveryPartner.findById(partnerId).session(session);
        return { deposit: existingDeposit, partner, idempotent: true };
      }
    }

    const existingByRef = await CodDeposit.findOne({
      referenceNumber: payload.referenceNumber
    }).session(session);
    if (existingByRef) {
      throw ApiError.conflict('A COD deposit with this referenceNumber already exists', 'DUPLICATE_DEPOSIT_REF');
    }

    const partner = await DeliveryPartner.findById(partnerId).session(session);
    if (!partner) {
      throw ApiError.notFound('Delivery partner not found', 'DELIVERY_PARTNER_NOT_FOUND');
    }

    const collections = await CodCollection.find({
      _id: { $in: uniqueCollectionIds },
      deliveryPartnerId: partnerId,
      status: 'COLLECTED_BY_PARTNER'
    }).session(session);

    if (collections.length !== uniqueCollectionIds.length) {
      throw ApiError.conflict(
        'One or more selected COD collections are invalid, belong to another partner, or were already deposited',
        'INVALID_COD_COLLECTION_SELECTION'
      );
    }

    const totalSelectedPaise = collections.reduce((sum, item) => sum + item.amountPaise, 0);
    if (totalSelectedPaise !== payload.amountPaise) {
      throw ApiError.badRequest(
        `Deposit amount (${payload.amountPaise}) must exactly match selected collections total (${totalSelectedPaise})`,
        'COD_DEPOSIT_AMOUNT_MISMATCH'
      );
    }

    const now = new Date();
    const [deposit] = await CodDeposit.create(
      [
        {
          deliveryPartnerId: partnerId,
          amountPaise: payload.amountPaise,
          collectionIds: uniqueCollectionIds,
          referenceNumber: payload.referenceNumber,
          idempotencyKey: payload.idempotencyKey || undefined,
          confirmedByAdminId: adminId,
          note: payload.note || '',
          depositedAt: now
        }
      ],
      { session }
    );

    const updateResult = await CodCollection.updateMany(
      {
        _id: { $in: uniqueCollectionIds },
        deliveryPartnerId: partnerId,
        status: 'COLLECTED_BY_PARTNER'
      },
      {
        $set: {
          status: 'DEPOSITED_TO_HUB',
          depositId: deposit._id,
          depositedAt: now
        }
      },
      { session }
    );

    if (updateResult.modifiedCount !== uniqueCollectionIds.length) {
      throw ApiError.conflict('Concurrent COD deposit modification detected', 'CONCURRENT_DEPOSIT_CONFLICT');
    }

    const updatedPartner = await DeliveryPartner.findOneAndUpdate(
      {
        _id: partnerId,
        codPendingDepositPaise: { $gte: payload.amountPaise }
      },
      {
        $inc: {
          codCashDepositedPaise: payload.amountPaise,
          codPendingDepositPaise: -payload.amountPaise
        }
      },
      { new: true, session }
    );

    if (!updatedPartner) {
      throw ApiError.conflict(
        'Delivery partner pending COD deposit balance is insufficient',
        'INSUFFICIENT_PENDING_COD_BALANCE'
      );
    }

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'COD_DEPOSIT_CONFIRMED',
      resourceType: 'CodDeposit',
      resourceId: deposit._id,
      beforeState: {
        codCashDepositedPaise: partner.codCashDepositedPaise,
        codPendingDepositPaise: partner.codPendingDepositPaise
      },
      afterState: {
        codCashDepositedPaise: updatedPartner.codCashDepositedPaise,
        codPendingDepositPaise: updatedPartner.codPendingDepositPaise,
        amountPaise: payload.amountPaise,
        referenceNumber: payload.referenceNumber
      },
      req,
      reason: payload.note || '',
      session
    });

    return { deposit, partner: updatedPartner, idempotent: false };
  });

  return {
    deposit: result.deposit.toSafeJSON(),
    partnerSummary: {
      codCashCollectedPaise: result.partner.codCashCollectedPaise,
      codCashDepositedPaise: result.partner.codCashDepositedPaise,
      codPendingDepositPaise: result.partner.codPendingDepositPaise
    },
    idempotent: result.idempotent
  };
}

async function getPartnerPayouts(partnerId) {
  const partner = await DeliveryPartner.findById(partnerId);
  if (!partner) {
    throw ApiError.notFound('Delivery partner not found', 'DELIVERY_PARTNER_NOT_FOUND');
  }

  const [pendingSettlements, payouts] = await Promise.all([
    DeliverySettlement.find({ deliveryPartnerId: partnerId, payoutStatus: 'PENDING_PAYOUT' }).sort({
      settledAt: 1
    }),
    DeliveryPayout.find({ deliveryPartnerId: partnerId }).sort({ paidAt: -1 }).limit(50)
  ]);

  return {
    partner: partner.toSafeJSON(),
    summary: {
      earningsTotalPaise: partner.earningsTotalPaise,
      pendingPayoutPaise: partner.pendingPayoutPaise,
      paidOutTotalPaise: partner.paidOutTotalPaise
    },
    pendingSettlements: pendingSettlements.map((s) => s.toSafeJSON()),
    payouts: payouts.map((p) => p.toSafeJSON())
  };
}

async function recordDeliveryPayout({ partnerId, payload, adminId, req }) {
  const uniqueSettlementIds = [...new Set(payload.settlementIds)];

  const result = await runInTransaction(async (session) => {
    if (payload.idempotencyKey) {
      const existingPayout = await DeliveryPayout.findOne({
        deliveryPartnerId: partnerId,
        idempotencyKey: payload.idempotencyKey
      }).session(session);
      if (existingPayout) {
        const partner = await DeliveryPartner.findById(partnerId).session(session);
        return { payout: existingPayout, partner, idempotent: true };
      }
    }

    const existingByRef = await DeliveryPayout.findOne({ payoutRef: payload.payoutRef }).session(session);
    if (existingByRef) {
      throw ApiError.conflict('A delivery payout with this payoutRef already exists', 'DUPLICATE_PAYOUT_REF');
    }

    const partner = await DeliveryPartner.findById(partnerId).session(session);
    if (!partner) {
      throw ApiError.notFound('Delivery partner not found', 'DELIVERY_PARTNER_NOT_FOUND');
    }

    const settlements = await DeliverySettlement.find({
      _id: { $in: uniqueSettlementIds },
      deliveryPartnerId: partnerId,
      payoutStatus: 'PENDING_PAYOUT'
    }).session(session);

    if (settlements.length !== uniqueSettlementIds.length) {
      throw ApiError.conflict(
        'One or more selected settlements are invalid, belong to another partner, or were already paid',
        'INVALID_SETTLEMENT_SELECTION'
      );
    }

    const totalSelectedPaise = settlements.reduce((sum, item) => sum + item.payoutAmountPaise, 0);
    if (totalSelectedPaise !== payload.amountPaise) {
      throw ApiError.badRequest(
        `Payout amount (${payload.amountPaise}) must exactly match selected settlements total (${totalSelectedPaise})`,
        'PAYOUT_AMOUNT_MISMATCH'
      );
    }

    const now = new Date();
    const [payout] = await DeliveryPayout.create(
      [
        {
          deliveryPartnerId: partnerId,
          amountPaise: payload.amountPaise,
          payoutRef: payload.payoutRef,
          method: payload.method || 'BANK_TRANSFER',
          idempotencyKey: payload.idempotencyKey || undefined,
          settlementIds: uniqueSettlementIds,
          processedByAdminId: adminId,
          note: payload.note || '',
          paidAt: now
        }
      ],
      { session }
    );

    const updateResult = await DeliverySettlement.updateMany(
      {
        _id: { $in: uniqueSettlementIds },
        deliveryPartnerId: partnerId,
        payoutStatus: 'PENDING_PAYOUT'
      },
      {
        $set: {
          payoutStatus: 'PAID',
          payoutId: payout._id
        }
      },
      { session }
    );

    if (updateResult.modifiedCount !== uniqueSettlementIds.length) {
      throw ApiError.conflict('Concurrent payout modification detected', 'CONCURRENT_PAYOUT_CONFLICT');
    }

    const updatedPartner = await DeliveryPartner.findOneAndUpdate(
      {
        _id: partnerId,
        pendingPayoutPaise: { $gte: payload.amountPaise }
      },
      {
        $inc: {
          pendingPayoutPaise: -payload.amountPaise,
          paidOutTotalPaise: payload.amountPaise
        }
      },
      { new: true, session }
    );

    if (!updatedPartner) {
      throw ApiError.conflict(
        'Delivery partner pending payout balance is insufficient',
        'INSUFFICIENT_PENDING_PAYOUT_BALANCE'
      );
    }

    await Promise.all([
      createNotification({
        audienceType: 'USER',
        targetRole: 'delivery_partner',
        targetUserId: partnerId,
        title: 'Payout Processed',
        body: `Payout of INR ${(payload.amountPaise / 100).toFixed(2)} (Ref: ${payload.payoutRef}) has been processed.`,
        type: 'DELIVERY_PAYOUT',
        data: { payoutId: payout._id.toString(), payoutRef: payload.payoutRef },
        createdByAdminId: adminId,
        session
      }),
      recordAuditLog({
        actorRole: 'admin',
        actorId: adminId,
        action: 'DELIVERY_PAYOUT_PROCESSED',
        resourceType: 'DeliveryPayout',
        resourceId: payout._id,
        beforeState: {
          pendingPayoutPaise: partner.pendingPayoutPaise,
          paidOutTotalPaise: partner.paidOutTotalPaise
        },
        afterState: {
          pendingPayoutPaise: updatedPartner.pendingPayoutPaise,
          paidOutTotalPaise: updatedPartner.paidOutTotalPaise,
          amountPaise: payload.amountPaise,
          payoutRef: payload.payoutRef
        },
        req,
        reason: payload.note || '',
        session
      })
    ]);

    return { payout, partner: updatedPartner, idempotent: false };
  });

  return {
    payout: result.payout.toSafeJSON(),
    partnerSummary: {
      earningsTotalPaise: result.partner.earningsTotalPaise,
      pendingPayoutPaise: result.partner.pendingPayoutPaise,
      paidOutTotalPaise: result.partner.paidOutTotalPaise
    },
    idempotent: result.idempotent
  };
}

async function broadcastNotification({ payload, adminId, req }) {
  const isAll = !payload.targetRole || payload.targetRole === 'all';
  const notification = await runInTransaction(async (session) => {
    const created = await createNotification({
      audienceType: isAll ? 'ALL' : 'ROLE',
      targetRole: isAll ? null : payload.targetRole,
      targetUserId: null,
      title: payload.title,
      body: payload.body,
      type: payload.type || 'ANNOUNCEMENT',
      data: payload.data || {},
      createdByAdminId: adminId,
      session
    });

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'NOTIFICATION_BROADCAST',
      resourceType: 'Notification',
      resourceId: created._id,
      afterState: { targetRole: payload.targetRole || 'all', title: payload.title },
      req,
      session
    });

    return created;
  });

  return {
    id: notification._id.toString(),
    audienceType: notification.audienceType,
    targetRole: notification.targetRole,
    title: notification.title,
    body: notification.body,
    type: notification.type,
    data: notification.data,
    createdAt: notification.createdAt
  };
}

module.exports = {
  listDeliveryPartners,
  createDeliveryPartner,
  updateDeliveryPartner,
  listAdminOrders,
  getAdminOrderDetail,
  updateAdminOrderStatus,
  assignOrderToPartner,
  getPartnerCodSummary,
  recordCodDeposit,
  getPartnerPayouts,
  recordDeliveryPayout,
  broadcastNotification
};
