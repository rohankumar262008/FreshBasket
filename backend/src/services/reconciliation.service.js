const crypto = require('crypto');
const { Order } = require('../models/Order');
const { Payment } = require('../models/Payment');
const { Product } = require('../models/Product');
const { InventoryAdjustment } = require('../models/InventoryAdjustment');
const { InventoryInspection } = require('../models/InventoryInspection');
const { runInTransaction } = require('../config/database');
const { recordAuditLog } = require('./audit.service');
const { finalizeCapturedPayment } = require('./payment.service');
const { releaseCouponUsageInTx } = require('./order.service');
const razorpayProvider = require('../integrations/razorpayProvider');
const { ApiError } = require('../utils/ApiError');

/**
 * Durable 3-step refund workflow:
 * 1) Persist REQUESTED refund entry inside MongoDB transaction BEFORE calling Razorpay.
 * 2) Reconcile existing gateway refunds matching idempotencyKey before creating a new refund.
 * 3) Persist gatewayRefundId & transition Order/Reconciliation only when confirmed PROCESSED.
 */
async function initiateOrderRefund(
  orderId,
  { amountPaise = null, reason = 'Order refund', idempotencyKey = null, adminId, req = null },
  env
) {
  const effectiveKey = idempotencyKey || `refund_${orderId}_${crypto.randomUUID()}`;
  let targetPaymentId;
  let refundAmount;
  let refundSubdocId;
  let gatewayPaymentId;
  let existingGatewayRefundId = null;

  await runInTransaction(async (session) => {
    const order = await Order.findById(orderId, null, { session });
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }
    if (order.paymentMethod !== 'RAZORPAY') {
      throw ApiError.badRequest('Refunds apply only to Razorpay orders', [], 'INVALID_PAYMENT_METHOD');
    }

    const payment = await Payment.findOne(
      { orderId: order._id, status: { $in: ['CAPTURED', 'CAPTURED_AFTER_EXPIRY', 'REFUNDED'] } },
      null,
      { session }
    );
    if (!payment || !payment.gatewayPaymentId) {
      throw ApiError.badRequest('No captured Razorpay payment found for this order', [], 'PAYMENT_NOT_CAPTURED');
    }

    const existingEntry = payment.refunds.find((r) => r.idempotencyKey === effectiveKey);
    if (existingEntry) {
      targetPaymentId = payment._id;
      refundSubdocId = existingEntry._id;
      refundAmount = existingEntry.amountPaise;
      gatewayPaymentId = payment.gatewayPaymentId;
      existingGatewayRefundId = existingEntry.gatewayRefundId;
      return;
    }

    const remainingRefundable = payment.amountPaise - payment.refundedAmountPaise;
    const requestedAmount = amountPaise ?? remainingRefundable;
    if (requestedAmount <= 0 || requestedAmount > remainingRefundable) {
      throw ApiError.conflict(
        `Invalid refund amount. Remaining refundable: ${remainingRefundable} paise`,
        'INVALID_REFUND_AMOUNT'
      );
    }

    payment.refunds.push({
      idempotencyKey: effectiveKey,
      amountPaise: requestedAmount,
      status: 'REQUESTED',
      reason,
      initiatedByAdminId: adminId,
      attemptCount: 1,
      requestedAt: new Date()
    });
    await payment.save({ session });

    const createdSub = payment.refunds[payment.refunds.length - 1];
    targetPaymentId = payment._id;
    refundSubdocId = createdSub._id;
    refundAmount = requestedAmount;
    gatewayPaymentId = payment.gatewayPaymentId;

    order.reconciliationStatus = 'REFUND_INITIATED';
    await order.save({ session });

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'REFUND_REQUESTED',
      resourceType: 'Order',
      resourceId: order._id.toString(),
      afterState: { idempotencyKey: effectiveKey, amountPaise: requestedAmount },
      req,
      reason,
      session
    });
  });

  // Step 2: Reconcile gateway refunds first before issuing a new refund (crash/timeout safety)
  let gatewayRefund = null;
  if (!existingGatewayRefundId) {
    const existingList = await razorpayProvider.fetchRefundsForPayment(gatewayPaymentId, env);
    const items = Array.isArray(existingList?.items) ? existingList.items : [];
    gatewayRefund = items.find((item) => item?.notes?.idempotencyKey === effectiveKey) || null;
  }

  if (!gatewayRefund && !existingGatewayRefundId) {
    gatewayRefund = await razorpayProvider.createRefund(
      {
        gatewayPaymentId,
        amountPaise: refundAmount,
        receipt: effectiveKey.slice(0, 40),
        notes: { orderId: orderId.toString(), idempotencyKey: effectiveKey }
      },
      env
    );
  }

  // Step 3: Persist gateway outcome inside transaction
  let finalRefund;
  await runInTransaction(async (session) => {
    const payment = await Payment.findById(targetPaymentId, null, { session });
    const entry = payment.refunds.id(refundSubdocId);
    if (!entry) return;

    if (entry.status === 'PROCESSED') {
      finalRefund = entry;
      return;
    }

    if (gatewayRefund) {
      entry.gatewayRefundId = gatewayRefund.id;
      const isProcessed = gatewayRefund.status === 'processed';
      entry.status = isProcessed ? 'PROCESSED' : 'INITIATED';
      if (isProcessed) {
        entry.processedAt = new Date();
        payment.refundedAmountPaise += entry.amountPaise;
        if (payment.refundedAmountPaise >= payment.amountPaise) {
          payment.status = 'REFUNDED';
        }
      }
      await payment.save({ session });

      if (isProcessed && payment.refundedAmountPaise >= payment.amountPaise) {
        const order = await Order.findById(payment.orderId, null, { session });
        if (order) {
          order.paymentStatus = 'REFUNDED';
          order.reconciliationStatus = 'RESOLVED';
          if (order.status !== 'DELIVERED') {
            await releaseCouponUsageInTx(order._id, session);
          }
          await order.save({ session });
        }
      }
    }

    finalRefund = entry;
  });

  return {
    orderId: orderId.toString(),
    refund: {
      id: finalRefund._id.toString(),
      idempotencyKey: finalRefund.idempotencyKey,
      gatewayRefundId: finalRefund.gatewayRefundId,
      amountPaise: finalRefund.amountPaise,
      status: finalRefund.status,
      requestedAt: finalRefund.requestedAt,
      processedAt: finalRefund.processedAt
    }
  };
}

async function listReconciliationCases({ page = 1, limit = 20 } = {}) {
  const filter = {
    reconciliationStatus: { $in: ['NEEDS_REFUND', 'REFUND_INITIATED', 'AMOUNT_MISMATCH'] }
  };
  const skip = (page - 1) * limit;
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments(filter)
  ]);

  return {
    items: orders.map((o) => o.toSafeJSON()),
    meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) }
  };
}

/**
 * Reconciles stuck AWAITING_PAYMENT orders and REQUESTED/INITIATED refunds against Razorpay.
 */
async function runReconciliationSweep(env) {
  let capturedCount = 0;
  let refundsResolved = 0;

  // 1. Check AWAITING_PAYMENT orders that have a gatewayOrderId
  const pendingPayments = await Payment.find({
    method: 'RAZORPAY',
    status: 'CREATED',
    gatewayOrderId: { $type: 'string' }
  }).limit(50);

  for (const payment of pendingPayments) {
    try {
      const res = await razorpayProvider.fetchOrderPayments(payment.gatewayOrderId, env);
      const captured = (res?.items || []).find((p) => p.status === 'captured');
      if (captured) {
        await finalizeCapturedPayment({
          orderId: payment.orderId,
          gatewayOrderId: payment.gatewayOrderId,
          gatewayPaymentId: captured.id,
          amountPaise: captured.amount
        });
        capturedCount += 1;
      }
    } catch {
      // Continue sweep on transient errors
    }
  }

  // 2. Reconcile REQUESTED / INITIATED refunds
  const openRefundPayments = await Payment.find({
    'refunds.status': { $in: ['REQUESTED', 'INITIATED'] }
  }).limit(50);

  for (const payment of openRefundPayments) {
    if (!payment.gatewayPaymentId) continue;
    try {
      const res = await razorpayProvider.fetchRefundsForPayment(payment.gatewayPaymentId, env);
      const gatewayRefunds = res?.items || [];

      await runInTransaction(async (session) => {
        const freshPayment = await Payment.findById(payment._id, null, { session });
        let modified = false;

        for (const entry of freshPayment.refunds) {
          if (entry.status !== 'REQUESTED' && entry.status !== 'INITIATED') continue;
          const match = gatewayRefunds.find(
            (gr) =>
              gr.id === entry.gatewayRefundId ||
              gr?.notes?.idempotencyKey === entry.idempotencyKey
          );
          if (match) {
            entry.gatewayRefundId = match.id;
            if (match.status === 'processed') {
              entry.status = 'PROCESSED';
              entry.processedAt = new Date();
              freshPayment.refundedAmountPaise += entry.amountPaise;
              refundsResolved += 1;
            } else {
              entry.status = 'INITIATED';
            }
            modified = true;
          }
        }

        if (modified) {
          if (freshPayment.refundedAmountPaise >= freshPayment.amountPaise) {
            freshPayment.status = 'REFUNDED';
            await Order.updateOne(
              { _id: freshPayment.orderId },
              { $set: { paymentStatus: 'REFUNDED', reconciliationStatus: 'RESOLVED' } },
              { session }
            );
          }
          await freshPayment.save({ session });
        }
      });
    } catch {
      // Continue sweep
    }
  }

  return { capturedCount, refundsResolved };
}

async function listInventoryInspections({ status, page = 1, limit = 20 } = {}) {
  const filter = status ? { status } : {};
  const skip = (page - 1) * limit;
  const [docs, total] = await Promise.all([
    InventoryInspection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    InventoryInspection.countDocuments(filter)
  ]);

  return {
    items: docs.map((d) => d.toSafeJSON()),
    meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) }
  };
}

/**
 * Admin resolves post-pack/assigned cancellation inspection: RESTOCK or WRITE_OFF.
 */
async function resolveInventoryInspection(inspectionId, { disposition, note = '' }, { adminId, req }) {
  let resolved;

  await runInTransaction(async (session) => {
    const inspection = await InventoryInspection.findOne(
      { _id: inspectionId, status: 'PENDING_INSPECTION' },
      null,
      { session }
    );
    if (!inspection) {
      throw ApiError.notFound('Pending inventory inspection not found', 'INSPECTION_NOT_FOUND');
    }

    if (disposition === 'RESTOCK') {
      for (const item of inspection.items) {
        const beforeProd = await Product.findOneAndUpdate(
          { _id: item.productId },
          { $inc: { stock: item.quantity } },
          { session, returnDocument: 'before' }
        );
        if (beforeProd) {
          const newStock = beforeProd.stock + item.quantity;
          if (beforeProd.isActive && newStock - beforeProd.reservedStock > 0) {
            await Product.updateOne({ _id: beforeProd._id }, { $set: { isAvailable: true } }, { session });
          }
          await InventoryAdjustment.create(
            [
              {
                productId: item.productId,
                type: 'RETURN',
                previousStock: beforeProd.stock,
                quantityDelta: item.quantity,
                newStock,
                reservedStockSnapshot: beforeProd.reservedStock,
                reason: `Inspection restock for order ${inspection.orderNumber}: ${note || 'Verified sellable'}`,
                adjustedByAdminId: adminId,
                orderId: inspection.orderId,
                actionType: 'ORDER_RESTORE'
              }
            ],
            { session }
          );
        }
      }
      inspection.status = 'RESTOCKED';
      await Order.updateOne(
        { _id: inspection.orderId },
        { $set: { inventoryState: 'RESTORED' } },
        { session }
      );
    } else {
      for (const item of inspection.items) {
        const prod = await Product.findById(item.productId, null, { session });
        if (prod) {
          await InventoryAdjustment.create(
            [
              {
                productId: item.productId,
                type: 'DAMAGE',
                previousStock: prod.stock,
                quantityDelta: 0,
                newStock: prod.stock,
                reservedStockSnapshot: prod.reservedStock,
                reason: `Inspection write-off for order ${inspection.orderNumber}: ${note || 'Damaged/perished'}`,
                adjustedByAdminId: adminId,
                orderId: inspection.orderId,
                actionType: 'ORDER_WRITE_OFF'
              }
            ],
            { session }
          );
        }
      }
      inspection.status = 'WRITTEN_OFF';
      await Order.updateOne(
        { _id: inspection.orderId },
        { $set: { inventoryState: 'WRITTEN_OFF' } },
        { session }
      );
    }

    inspection.resolutionNote = note;
    inspection.inspectedByAdminId = adminId;
    inspection.resolvedAt = new Date();
    await inspection.save({ session });

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'INVENTORY_INSPECTION_RESOLVED',
      resourceType: 'InventoryInspection',
      resourceId: inspection._id.toString(),
      afterState: { disposition, orderId: inspection.orderId.toString() },
      req,
      reason: note,
      session
    });

    resolved = inspection;
  });

  return resolved.toSafeJSON();
}

module.exports = {
  initiateOrderRefund,
  listReconciliationCases,
  runReconciliationSweep,
  listInventoryInspections,
  resolveInventoryInspection
};
