const { Order } = require('../models/Order');
const { Payment } = require('../models/Payment');
const { Product } = require('../models/Product');
const { runInTransaction } = require('../config/database');
const { releaseCouponUsageInTx } = require('../services/order.service');
const { logger } = require('../config/logger');

/**
 * Expires unpaid Razorpay AWAITING_PAYMENT orders past reservationExpiresAt,
 * releasing reservedStock and reserved coupon quotas while leaving customer Cart intact.
 */
async function sweepExpiredReservations({ limit = 50 } = {}) {
  const now = new Date();
  const expiredOrders = await Order.find({
    status: 'AWAITING_PAYMENT',
    inventoryState: 'RESERVED',
    reservationExpiresAt: { $lte: now }
  })
    .select('_id')
    .limit(limit);

  let expiredCount = 0;

  for (const candidate of expiredOrders) {
    await runInTransaction(async (session) => {
      const order = await Order.findOne(
        {
          _id: candidate._id,
          status: 'AWAITING_PAYMENT',
          inventoryState: 'RESERVED',
          reservationExpiresAt: { $lte: new Date() }
        },
        null,
        { session }
      );
      if (!order) return;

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

      await Payment.updateMany(
        { orderId: order._id, status: { $in: ['CREATED', 'FAILED'] } },
        { $set: { status: 'EXPIRED', failureReason: 'Payment reservation expired' } },
        { session }
      );

      order.status = 'CANCELLED';
      order.paymentStatus = 'FAILED';
      order.inventoryState = 'RELEASED';
      order.cancelReason = 'PAYMENT_TIMEOUT';
      order.reservationExpiresAt = null;
      order.statusHistory.push({
        status: 'CANCELLED',
        changedByRole: 'system',
        note: 'Checkout reservation expired (PAYMENT_TIMEOUT)',
        timestamp: new Date()
      });
      await order.save({ session });
      expiredCount += 1;
    });
  }

  return { expiredCount };
}

function startReservationSweeper({ intervalMs = 60000 } = {}) {
  const timer = setInterval(() => {
    sweepExpiredReservations().catch((err) => {
      logger.error('Reservation sweeper iteration failed', { error: err });
    });
  }, intervalMs);
  timer.unref();
  return timer;
}

module.exports = {
  sweepExpiredReservations,
  startReservationSweeper
};
