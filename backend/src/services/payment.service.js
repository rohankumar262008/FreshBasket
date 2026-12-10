const crypto = require('crypto');
const { Order } = require('../models/Order');
const { Payment } = require('../models/Payment');
const { Product } = require('../models/Product');
const { Cart } = require('../models/Cart');
const { Coupon } = require('../models/Coupon');
const { CouponUsage } = require('../models/CouponUsage');
const { InventoryAdjustment } = require('../models/InventoryAdjustment');
const { WebhookEvent } = require('../models/WebhookEvent');
const { runInTransaction } = require('../config/database');
const { recordAuditLog } = require('./audit.service');
const { createNotification } = require('./notification.service');
const { releaseCouponUsageInTx } = require('./order.service');
const razorpayProvider = require('../integrations/razorpayProvider');
const { ApiError } = require('../utils/ApiError');

/**
 * Idempotently creates or returns a Razorpay gateway order for an active AWAITING_PAYMENT order.
 */
async function createOrFetchRazorpayOrder(userId, orderId, env) {
  const order = await Order.findOne({ _id: orderId, userId });
  if (!order) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }
  if (order.paymentMethod !== 'RAZORPAY') {
    throw ApiError.badRequest('Order does not use Razorpay payment', [], 'INVALID_PAYMENT_METHOD');
  }
  if (order.status !== 'AWAITING_PAYMENT') {
    throw ApiError.badRequest(`Order is already ${order.status}`, [], 'INVALID_ORDER_STATUS');
  }
  if (order.reservationExpiresAt && order.reservationExpiresAt <= new Date()) {
    throw ApiError.badRequest('Checkout reservation has expired', [], 'RESERVATION_EXPIRED');
  }

  const payment = await Payment.findOne({ orderId: order._id, method: 'RAZORPAY' }).sort({ createdAt: -1 });
  if (!payment) {
    throw ApiError.notFound('Payment record not found', 'PAYMENT_NOT_FOUND');
  }

  if (!payment.gatewayOrderId) {
    const rzpOrder = await razorpayProvider.createOrder(
      {
        amountPaise: order.pricing.totalAmountPaise,
        currency: 'INR',
        receipt: order.orderNumber,
        notes: { orderId: order._id.toString() }
      },
      env
    );
    payment.gatewayOrderId = rzpOrder.id;
    await payment.save();
  }

  return {
    orderId: order._id.toString(),
    orderNumber: order.orderNumber,
    gatewayOrderId: payment.gatewayOrderId,
    amountPaise: order.pricing.totalAmountPaise,
    currency: payment.currency,
    razorpayKeyId: env.RAZORPAY_KEY_ID || null,
    reservationExpiresAt: order.reservationExpiresAt
  };
}

/**
 * Atomically finalizes a confirmed Razorpay capture inside a MongoDB Replica-Set transaction.
 * Shared by client /verify and server webhook payment.captured.
 */
async function finalizeCapturedPayment({
  orderId,
  gatewayOrderId,
  gatewayPaymentId,
  gatewaySignature = '',
  amountPaise,
  rawWebhookPayload = null
}) {
  let resultOrder;
  let resultPayment;

  await runInTransaction(async (session) => {
    const order = await Order.findById(orderId, null, { session });
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    const payment = await Payment.findOne(
      { orderId: order._id, gatewayOrderId },
      null,
      { session }
    );
    if (!payment) {
      throw ApiError.notFound('Matching payment record not found', 'PAYMENT_NOT_FOUND');
    }

    // Idempotent return if already captured
    if (order.paymentStatus === 'PAID' && payment.status === 'CAPTURED') {
      resultOrder = order;
      resultPayment = payment;
      return;
    }

    // Late capture after expiry/cancellation -> flag NEEDS_REFUND, never re-deduct released stock
    if (order.status === 'CANCELLED') {
      payment.gatewayPaymentId = gatewayPaymentId;
      payment.gatewaySignature = gatewaySignature;
      payment.status = 'CAPTURED_AFTER_EXPIRY';
      payment.verifiedAt = new Date();
      if (rawWebhookPayload) payment.rawWebhookPayload = rawWebhookPayload;
      await payment.save({ session });

      order.reconciliationStatus = 'NEEDS_REFUND';
      await order.save({ session });

    await createNotification({
      audienceType: 'USER',
      targetRole: 'customer',
      targetUserId: order.userId,
      title: `Order ${order.orderNumber} Placed`,
      body: 'Payment confirmed! Your FreshBasket order is now being prepared.',
      type: 'ORDER_STATUS',
      data: { orderId: order._id.toString(), status: 'PLACED' },
      eventKey: `ORDER:${order._id.toString()}:PLACED`,
      session
    });

      await recordAuditLog({
        actorRole: 'system',
        action: 'LATE_PAYMENT_CAPTURED_AFTER_EXPIRY',
        resourceType: 'Order',
        resourceId: order._id.toString(),
        afterState: { gatewayPaymentId, amountPaise, reconciliationStatus: 'NEEDS_REFUND' },
        session
      });

      resultOrder = order;
      resultPayment = payment;
      return;
    }

    if (amountPaise !== order.pricing.totalAmountPaise) {
      order.reconciliationStatus = 'AMOUNT_MISMATCH';
      await order.save({ session });

    await createNotification({
      audienceType: 'USER',
      targetRole: 'customer',
      targetUserId: order.userId,
      title: `Order ${order.orderNumber} Placed`,
      body: 'Payment confirmed! Your FreshBasket order is now being prepared.',
      type: 'ORDER_STATUS',
      data: { orderId: order._id.toString(), status: 'PLACED' },
      eventKey: `ORDER:${order._id.toString()}:PLACED`,
      session
    });
      await recordAuditLog({
        actorRole: 'system',
        action: 'PAYMENT_AMOUNT_MISMATCH',
        resourceType: 'Order',
        resourceId: order._id.toString(),
        afterState: { expected: order.pricing.totalAmountPaise, received: amountPaise },
        session
      });
      throw ApiError.conflict('Captured payment amount does not match order total', 'AMOUNT_MISMATCH');
    }

    const now = new Date();

    // Convert reservedStock -> stock deduction atomically
    if (order.inventoryState === 'RESERVED') {
      for (const item of order.items) {
        const beforeProd = await Product.findOneAndUpdate(
          {
            _id: item.productId,
            stock: { $gte: item.quantity },
            reservedStock: { $gte: item.quantity }
          },
          {
            $inc: {
              stock: -item.quantity,
              reservedStock: -item.quantity,
              soldCount: item.quantity
            }
          },
          { session, returnDocument: 'before' }
        );

        if (!beforeProd) {
          throw ApiError.conflict('Inventory reservation mismatch during capture', 'INSUFFICIENT_STOCK');
        }

        const newStock = beforeProd.stock - item.quantity;
        const newReserved = beforeProd.reservedStock - item.quantity;
        if (beforeProd.isActive) {
          await Product.updateOne(
            { _id: beforeProd._id },
            { $set: { isAvailable: newStock - newReserved > 0 } },
            { session }
          );
        }

        await InventoryAdjustment.create(
          [
            {
              productId: item.productId,
              type: 'DEDUCTION',
              previousStock: beforeProd.stock,
              quantityDelta: -item.quantity,
              newStock,
              reservedStockSnapshot: newReserved,
              reason: `Razorpay payment captured for order ${order.orderNumber}`,
              orderId: order._id,
              actionType: 'ORDER_DEDUCT'
            }
          ],
          { session }
        );
      }
      order.inventoryState = 'DEDUCTED';
    }

    // Finalize coupon reservation -> confirmed
    const usage = await CouponUsage.findOneAndUpdate(
      { orderId: order._id, status: 'RESERVED' },
      { $set: { status: 'CONFIRMED' } },
      { session, returnDocument: 'before' }
    );
    if (usage) {
      await Coupon.updateOne(
        { _id: usage.couponId },
        { $inc: { reservedCount: -1, usedCount: 1 } },
        { session }
      );
    }

    payment.gatewayPaymentId = gatewayPaymentId;
    if (gatewaySignature) payment.gatewaySignature = gatewaySignature;
    if (rawWebhookPayload) payment.rawWebhookPayload = rawWebhookPayload;
    payment.status = 'CAPTURED';
    payment.verifiedAt = now;
    await payment.save({ session });

    order.status = 'PLACED';
    order.paymentStatus = 'PAID';
    order.reservationExpiresAt = null;
    order.statusHistory.push({
      status: 'PLACED',
      changedByRole: 'system',
      note: `Razorpay payment ${gatewayPaymentId} verified and captured`,
      timestamp: now
    });
    await order.save({ session });

    await createNotification({
      audienceType: 'USER',
      targetRole: 'customer',
      targetUserId: order.userId,
      title: `Order ${order.orderNumber} Placed`,
      body: 'Payment confirmed! Your FreshBasket order is now being prepared.',
      type: 'ORDER_STATUS',
      data: { orderId: order._id.toString(), status: 'PLACED' },
      eventKey: `ORDER:${order._id.toString()}:PLACED`,
      session
    });

    // Clear customer cart ONLY after confirmed payment capture
    await Cart.updateOne(
      { userId: order.userId },
      { $set: { items: [], couponCode: null } },
      { session }
    );

    resultOrder = order;
    resultPayment = payment;
  });

  return { order: resultOrder.toSafeJSON(), paymentStatus: resultPayment.status };
}

/**
 * Server-authoritative verification: validates HMAC signature AND fetches payment status/amount/currency from Razorpay.
 */
async function verifyRazorpayPayment(
  userId,
  { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature },
  env
) {
  const order = await Order.findOne({ _id: orderId, userId });
  if (!order) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }
  const payment = await Payment.findOne({ orderId: order._id, gatewayOrderId: razorpayOrderId });
  if (!payment) {
    throw ApiError.badRequest('Razorpay order ID does not match internal payment record', [], 'INVALID_PAYMENT');
  }

  const sigValid = razorpayProvider.verifyPaymentSignature(
    { razorpayOrderId, razorpayPaymentId, razorpaySignature },
    env
  );
  if (!sigValid) {
    throw ApiError.unauthorized('Invalid Razorpay payment signature', 'INVALID_SIGNATURE');
  }

  // Authoritative server-to-server payment check OUTSIDE transaction
  const gatewayPayment = await razorpayProvider.fetchPayment(razorpayPaymentId, env);
  if (gatewayPayment.order_id !== payment.gatewayOrderId) {
    throw ApiError.conflict('Gateway payment does not belong to this Razorpay order', 'PAYMENT_MISMATCH');
  }
  if (gatewayPayment.currency !== 'INR') {
    throw ApiError.conflict('Unsupported payment currency', 'CURRENCY_MISMATCH');
  }
  if (gatewayPayment.amount !== order.pricing.totalAmountPaise) {
    throw ApiError.conflict('Gateway payment amount does not match order total', 'AMOUNT_MISMATCH');
  }
  if (gatewayPayment.status !== 'captured') {
    throw ApiError.conflict(`Payment is not captured (status: ${gatewayPayment.status})`, 'PAYMENT_NOT_CAPTURED');
  }

  return finalizeCapturedPayment({
    orderId: order._id,
    gatewayOrderId: razorpayOrderId,
    gatewayPaymentId: razorpayPaymentId,
    gatewaySignature: razorpaySignature,
    amountPaise: gatewayPayment.amount
  });
}

async function reportPaymentFailure(
  userId,
  { orderId, razorpayOrderId, reason = 'Payment failed', abandonCheckout = false }
) {
  let updatedOrder;

  await runInTransaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, userId }, null, { session });
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }
    if (order.paymentStatus === 'PAID') {
      updatedOrder = order;
      return;
    }

    await Payment.updateOne(
      { orderId: order._id, gatewayOrderId: razorpayOrderId, status: { $ne: 'CAPTURED' } },
      { $set: { status: 'FAILED', failureReason: reason } },
      { session }
    );

    if (abandonCheckout && order.status === 'AWAITING_PAYMENT' && order.inventoryState === 'RESERVED') {
      for (const item of order.items) {
        const updatedProd = await Product.findOneAndUpdate(
          { _id: item.productId, reservedStock: { $gte: item.quantity } },
          { $inc: { reservedStock: -item.quantity } },
          { session, returnDocument: 'after' }
        );
        if (updatedProd && updatedProd.isActive && updatedProd.stock - updatedProd.reservedStock > 0) {
          await Product.updateOne({ _id: updatedProd._id }, { $set: { isAvailable: true } }, { session });
        }
      }
      await releaseCouponUsageInTx(order._id, session);

      order.status = 'CANCELLED';
      order.paymentStatus = 'FAILED';
      order.inventoryState = 'RELEASED';
      order.cancelReason = reason;
      order.reservationExpiresAt = null;
      order.statusHistory.push({
        status: 'CANCELLED',
        changedByRole: 'customer',
        changedById: userId.toString(),
        note: `Checkout abandoned: ${reason}`,
        timestamp: new Date()
      });
      await order.save({ session });

    await createNotification({
      audienceType: 'USER',
      targetRole: 'customer',
      targetUserId: order.userId,
      title: `Order ${order.orderNumber} Placed`,
      body: 'Payment confirmed! Your FreshBasket order is now being prepared.',
      type: 'ORDER_STATUS',
      data: { orderId: order._id.toString(), status: 'PLACED' },
      eventKey: `ORDER:${order._id.toString()}:PLACED`,
      session
    });
    }

    updatedOrder = order;
  });

  return updatedOrder.toSafeJSON();
}

/**
 * Handles Razorpay webhooks with raw-body HMAC verification, duplicate deduplication,
 * and out-of-order protection so delayed failures never overwrite confirmed payments.
 */
async function handleRazorpayWebhook({ rawBody, signatureHeader, headerEventId }, env) {
  const sigValid = razorpayProvider.verifyWebhookSignature({ rawBody, signatureHeader }, env);
  if (!sigValid) {
    throw ApiError.unauthorized('Invalid Razorpay webhook signature', 'INVALID_SIGNATURE');
  }

  const payloadStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
  const payload = JSON.parse(payloadStr);
  const eventType = payload.event || 'unknown';
  const payloadHash = crypto.createHash('sha256').update(payloadStr).digest('hex');
  const eventId = headerEventId || `${eventType}:${payloadHash}`;

  let webhookRecord;
  try {
    webhookRecord = await WebhookEvent.create({
      provider: 'RAZORPAY',
      eventId,
      eventType,
      payloadHash,
      status: 'PROCESSED'
    });
  } catch (err) {
    if (err && err.code === 11000) {
      return { duplicate: true, eventId };
    }
    throw err;
  }

  if (eventType === 'payment.captured') {
    const entity = payload?.payload?.payment?.entity;
    if (entity?.order_id) {
      const payment = await Payment.findOne({ gatewayOrderId: entity.order_id });
      if (payment) {
        await finalizeCapturedPayment({
          orderId: payment.orderId,
          gatewayOrderId: entity.order_id,
          gatewayPaymentId: entity.id,
          amountPaise: entity.amount,
          rawWebhookPayload: payload
        });
      }
    }
  } else if (eventType === 'payment.failed') {
    const entity = payload?.payload?.payment?.entity;
    if (entity?.order_id) {
      const payment = await Payment.findOne({ gatewayOrderId: entity.order_id });
      if (payment) {
        const order = await Order.findById(payment.orderId);
        // Out-of-order protection: never overwrite a confirmed/captured payment
        if (payment.status === 'CAPTURED' || (order && order.paymentStatus === 'PAID')) {
          webhookRecord.status = 'IGNORED_OUT_OF_ORDER';
          await webhookRecord.save();
          return { ignoredOutOfOrder: true, eventId };
        }
        await Payment.updateOne(
          { _id: payment._id, status: { $ne: 'CAPTURED' } },
          {
            $set: {
              status: 'FAILED',
              failureReason: entity.error_description || 'Payment failed',
              rawWebhookPayload: payload
            }
          }
        );
      }
    }
  } else if (eventType === 'refund.processed') {
    const refundEntity = payload?.payload?.refund?.entity;
    if (refundEntity?.payment_id && refundEntity?.id) {
      await runInTransaction(async (session) => {
        const payment = await Payment.findOne({ gatewayPaymentId: refundEntity.payment_id }, null, { session });
        if (!payment) return;

        const targetRefund = payment.refunds.find(
          (r) =>
            r.gatewayRefundId === refundEntity.id ||
            (refundEntity.notes?.idempotencyKey && r.idempotencyKey === refundEntity.notes.idempotencyKey)
        );
        if (targetRefund && targetRefund.status !== 'PROCESSED') {
          targetRefund.gatewayRefundId = refundEntity.id;
          targetRefund.status = 'PROCESSED';
          targetRefund.processedAt = new Date();
          payment.refundedAmountPaise += targetRefund.amountPaise;
          if (payment.refundedAmountPaise >= payment.amountPaise) {
            payment.status = 'REFUNDED';
          }
          await payment.save({ session });

          if (payment.refundedAmountPaise >= payment.amountPaise) {
            await Order.updateOne(
              { _id: payment.orderId },
              { $set: { paymentStatus: 'REFUNDED', reconciliationStatus: 'RESOLVED' } },
              { session }
            );
          }
        }
      });
    }
  }

  return { processed: true, eventId, eventType };
}

module.exports = {
  createOrFetchRazorpayOrder,
  finalizeCapturedPayment,
  verifyRazorpayPayment,
  reportPaymentFailure,
  handleRazorpayWebhook
};
