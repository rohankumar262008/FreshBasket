const crypto = require('crypto');
const { Cart } = require('../models/Cart');
const { Address } = require('../models/Address');
const { Product } = require('../models/Product');
const { Coupon } = require('../models/Coupon');
const { CouponUsage } = require('../models/CouponUsage');
const { Order } = require('../models/Order');
const { Payment } = require('../models/Payment');
const { DeliveryPartner } = require('../models/DeliveryPartner');
const { InventoryAdjustment } = require('../models/InventoryAdjustment');
const { InventoryInspection } = require('../models/InventoryInspection');
const { runInTransaction } = require('../config/database');
const { calculateOrderPricing } = require('./pricing.service');
const { recordAuditLog } = require('./audit.service');
const { createNotification } = require('./notification.service');
const {
  generateNumericOtp,
  hashDeliveryOtp,
  encryptDeliveryOtp,
  decryptDeliveryOtp
} = require('../utils/crypto');
const razorpayProvider = require('../integrations/razorpayProvider');
const { ApiError } = require('../utils/ApiError');

function generateOrderNumber() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `FB-${datePart}-${randPart}`;
}

/**
 * Places a COD or Razorpay order inside a MongoDB Replica-Set ACID transaction.
 * External Razorpay gateway calls ALWAYS run outside the transaction callback.
 */
async function placeOrder(
  userId,
  { addressId, paymentMethod, deliveryInstructions = '', idempotencyKey = null },
  env
) {
  if (idempotencyKey) {
    const existing = await Order.findOne({ userId, idempotencyKey });
    if (existing) {
      const existingPayment = await Payment.findOne({ orderId: existing._id }).sort({ createdAt: -1 });
      return {
        order: existing.toSafeJSON(),
        payment: existingPayment
          ? {
              status: existingPayment.status,
              gatewayOrderId: existingPayment.gatewayOrderId || null,
              amountPaise: existingPayment.amountPaise,
              currency: existingPayment.currency,
              razorpayKeyId: env.RAZORPAY_KEY_ID || null
            }
          : null,
        idempotentReplay: true
      };
    }
  }

  let createdOrder;
  let createdPayment;

  await runInTransaction(async (session) => {
    if (idempotencyKey) {
      const dup = await Order.findOne({ userId, idempotencyKey }, null, { session });
      if (dup) {
        createdOrder = dup;
        createdPayment = await Payment.findOne({ orderId: dup._id }, null, { session }).sort({ createdAt: -1 });
        return;
      }
    }

    const cart = await Cart.findOne({ userId }, null, { session });
    if (!cart || cart.items.length === 0) {
      throw ApiError.badRequest('Your cart is empty', [], 'EMPTY_CART');
    }

    const address = await Address.findOne({ _id: addressId, userId }, null, { session });
    if (!address) {
      throw ApiError.notFound('Delivery address not found', 'ADDRESS_NOT_FOUND');
    }

    const productIds = cart.items.map((i) => i.productId);
    const products = await Product.find({ _id: { $in: productIds } }, null, { session });
    const productMap = new Map(products.map((p) => [p._id.toString(), p]));

    const itemsWithProducts = cart.items.map((item) => {
      const product = productMap.get(item.productId.toString());
      if (!product || !product.isActive) {
        throw ApiError.badRequest('One or more cart items are no longer available', [], 'PRODUCT_UNAVAILABLE');
      }
      return { product, quantity: item.quantity };
    });

    const pricingResult = await calculateOrderPricing({
      itemsWithProducts,
      couponCode: cart.couponCode,
      userId,
      strictCoupon: true,
      session
    });

    // Reserve or deduct coupon usage inside transaction
    if (pricingResult.coupon) {
      const couponInc = paymentMethod === 'COD' ? { usedCount: 1 } : { reservedCount: 1 };
      const updatedCoupon = await Coupon.findOneAndUpdate(
        {
          _id: pricingResult.coupon._id,
          isActive: true,
          $expr: {
            $or: [
              { $eq: ['$usageLimit', null] },
              { $lt: [{ $add: ['$usedCount', '$reservedCount'] }, '$usageLimit'] }
            ]
          }
        },
        { $inc: couponInc },
        { session, returnDocument: 'after' }
      );
      if (!updatedCoupon) {
        throw ApiError.conflict('Coupon usage limit reached', 'COUPON_LIMIT_EXCEEDED');
      }
    }

    // Reserve (Razorpay) or deduct (COD) stock atomically
    const stockSnapshots = [];
    for (const priced of pricingResult.pricedItems) {
      const qty = priced.quantity;
      const updateOp =
        paymentMethod === 'COD'
          ? { $inc: { stock: -qty, soldCount: qty } }
          : { $inc: { reservedStock: qty } };

      const beforeProd = await Product.findOneAndUpdate(
        {
          _id: priced.product._id,
          isActive: true,
          $expr: { $gte: [{ $subtract: ['$stock', '$reservedStock'] }, qty] }
        },
        updateOp,
        { session, returnDocument: 'before' }
      );

      if (!beforeProd) {
        throw ApiError.conflict(
          `Insufficient stock for '${priced.product.name}'`,
          'INSUFFICIENT_STOCK'
        );
      }

      const nextStock = paymentMethod === 'COD' ? beforeProd.stock - qty : beforeProd.stock;
      const nextReserved = paymentMethod === 'RAZORPAY' ? beforeProd.reservedStock + qty : beforeProd.reservedStock;
      const availableAfter = nextStock - nextReserved;

      if (beforeProd.isAvailable && availableAfter <= 0) {
        await Product.updateOne(
          { _id: beforeProd._id },
          { $set: { isAvailable: false } },
          { session }
        );
      }

      stockSnapshots.push({
        productId: beforeProd._id,
        previousStock: beforeProd.stock,
        newStock: nextStock,
        reservedStockSnapshot: nextReserved,
        qty
      });
    }

    const now = new Date();
    const isCod = paymentMethod === 'COD';
    const ttlMinutes = pricingResult.settings.paymentReservationTtlMinutes || env.PAYMENT_RESERVATION_TTL_MINUTES;
    const reservationExpiresAt = isCod ? null : new Date(now.getTime() + ttlMinutes * 60 * 1000);
    const initialStatus = isCod ? 'PLACED' : 'AWAITING_PAYMENT';

    const [orderDoc] = await Order.create(
      [
        {
          orderNumber: generateOrderNumber(),
          userId,
          ...(idempotencyKey ? { idempotencyKey } : {}),
          items: pricingResult.pricedItems.map((entry) => ({
            productId: entry.product._id,
            nameSnapshot: entry.product.name,
            skuSnapshot: entry.product.sku,
            imageSnapshot: entry.product.images?.[0]?.url || '',
            unitSnapshot: `${entry.product.unitValue} ${entry.product.unitType}`,
            unitPricePaise: entry.unitPricePaise,
            gstRateBps: entry.gstRateBps,
            quantity: entry.quantity,
            lineTotalPaise: entry.lineTotalPaise,
            discountSharePaise: entry.discountSharePaise,
            taxableAmountPaise: entry.taxableAmountPaise,
            taxPaise: entry.taxPaise
          })),
          shippingAddressSnapshot: {
            label: address.label,
            recipientName: address.recipientName,
            phone: address.phone,
            line1: address.line1,
            line2: address.line2,
            landmark: address.landmark,
            city: address.city,
            state: address.state,
            postalCode: address.postalCode,
            ...(address.location ? { location: address.location } : {})
          },
          deliveryInstructions,
          pricing: pricingResult.pricing,
          couponSnapshot: pricingResult.coupon
            ? {
                couponId: pricingResult.coupon._id,
                code: pricingResult.coupon.code,
                discountType: pricingResult.coupon.discountType,
                discountPaise: pricingResult.pricing.discountPaise
              }
            : { couponId: null, code: null, discountType: null, discountPaise: 0 },
          paymentMethod,
          paymentStatus: 'PENDING',
          status: initialStatus,
          inventoryState: isCod ? 'DEDUCTED' : 'RESERVED',
          reservationExpiresAt,
          deliveryFeePayoutPaise: pricingResult.settings.defaultDeliveryFeePayoutPaise || 4000,
          statusHistory: [
            {
              status: initialStatus,
              changedByRole: 'customer',
              changedById: userId.toString(),
              note: isCod ? 'Order placed (Cash on Delivery)' : 'Order awaiting Razorpay payment',
              timestamp: now
            }
          ]
        }
      ],
      { session }
    );

    if (pricingResult.coupon) {
      await CouponUsage.create(
        [
          {
            couponId: pricingResult.coupon._id,
            userId,
            orderId: orderDoc._id,
            status: isCod ? 'CONFIRMED' : 'RESERVED',
            expiresAt: reservationExpiresAt
          }
        ],
        { session }
      );
    }

    if (isCod) {
      for (const snap of stockSnapshots) {
        await InventoryAdjustment.create(
          [
            {
              productId: snap.productId,
              type: 'DEDUCTION',
              previousStock: snap.previousStock,
              quantityDelta: -snap.qty,
              newStock: snap.newStock,
              reservedStockSnapshot: snap.reservedStockSnapshot,
              reason: `COD order ${orderDoc.orderNumber} placed`,
              orderId: orderDoc._id,
              actionType: 'ORDER_DEDUCT'
            }
          ],
          { session }
        );
      }

      // Clear cart immediately for COD orders; Razorpay clears cart only upon capture
      await Cart.updateOne(
        { _id: cart._id },
        { $set: { items: [], couponCode: null } },
        { session }
      );

      await createNotification({
        audienceType: 'USER',
        targetRole: 'customer',
        targetUserId: userId,
        title: `Order ${orderDoc.orderNumber} Placed`,
        body: 'Your FreshBasket COD order has been placed.',
        type: 'ORDER_STATUS',
        data: { orderId: orderDoc._id.toString(), status: 'PLACED' },
        eventKey: `ORDER:${orderDoc._id.toString()}:PLACED`,
        session
      });
    }

    const [paymentDoc] = await Payment.create(
      [
        {
          orderId: orderDoc._id,
          userId,
          method: paymentMethod,
          amountPaise: orderDoc.pricing.totalAmountPaise,
          currency: 'INR',
          status: isCod ? 'PENDING_COLLECTION' : 'CREATED'
        }
      ],
      { session }
    );

    createdOrder = orderDoc;
    createdPayment = paymentDoc;
  });

  if (paymentMethod === 'COD') {
    return {
      order: createdOrder.toSafeJSON(),
      payment: {
        status: createdPayment.status,
        amountPaise: createdPayment.amountPaise,
        currency: createdPayment.currency
      }
    };
  }

  // External Razorpay API call strictly OUTSIDE the MongoDB transaction
  let gatewayError = null;
  if (!createdPayment.gatewayOrderId) {
    try {
      const rzpOrder = await razorpayProvider.createOrder(
        {
          amountPaise: createdOrder.pricing.totalAmountPaise,
          currency: 'INR',
          receipt: createdOrder.orderNumber,
          notes: { orderId: createdOrder._id.toString() }
        },
        env
      );
      createdPayment.gatewayOrderId = rzpOrder.id;
      await createdPayment.save();
    } catch (err) {
      gatewayError = err.message;
    }
  }

  return {
    order: createdOrder.toSafeJSON(),
    payment: {
      status: createdPayment.status,
      gatewayOrderId: createdPayment.gatewayOrderId || null,
      amountPaise: createdPayment.amountPaise,
      currency: createdPayment.currency,
      razorpayKeyId: env.RAZORPAY_KEY_ID || null,
      ...(gatewayError ? { gatewayError, retryRequired: true } : {})
    }
  };
}

/**
 * Releases a CouponUsage inside an active transaction, keeping Coupon counters exact.
 */
async function releaseCouponUsageInTx(orderId, session) {
  const usage = await CouponUsage.findOneAndUpdate(
    { orderId, status: { $in: ['RESERVED', 'CONFIRMED'] } },
    { $set: { status: 'RELEASED', releasedAt: new Date() } },
    { session, returnDocument: 'before' }
  );
  if (!usage) return;

  const incField = usage.status === 'RESERVED' ? { reservedCount: -1 } : { usedCount: -1 };
  await Coupon.updateOne({ _id: usage.couponId }, { $inc: incField }, { session });
}

/**
 * Idempotent cancellation adhering to fulfillment status rules and post-pack inspection.
 */
async function cancelOrder(orderId, { actorRole, actorId, reason = 'Cancelled by user', req = null }) {
  let updatedOrder;

  await runInTransaction(async (session) => {
    const query = actorRole === 'customer' ? { _id: orderId, userId: actorId } : { _id: orderId };
    const order = await Order.findOne(query, null, { session });
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    if (order.status === 'CANCELLED') {
      updatedOrder = order;
      return;
    }

    const forbiddenForAll = ['PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED'];
    if (forbiddenForAll.includes(order.status)) {
      throw ApiError.badRequest(
        `Order cannot be cancelled once it is ${order.status}`,
        [],
        'CANCELLATION_NOT_ALLOWED'
      );
    }

    const customerAllowed = ['AWAITING_PAYMENT', 'PLACED', 'CONFIRMED'];
    if (actorRole === 'customer' && !customerAllowed.includes(order.status)) {
      throw ApiError.badRequest(
        `Customer cancellation is not allowed after order is ${order.status}`,
        [],
        'CANCELLATION_NOT_ALLOWED'
      );
    }

    const previousStatus = order.status;
    const now = new Date();
    let nextInventoryState = order.inventoryState;

    if (order.inventoryState === 'RESERVED') {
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
      nextInventoryState = 'RELEASED';
      await Payment.updateMany(
        { orderId: order._id, status: { $in: ['CREATED', 'FAILED'] } },
        { $set: { status: 'EXPIRED', failureReason: reason } },
        { session }
      );
    } else if (order.inventoryState === 'DEDUCTED') {
      if (['PLACED', 'CONFIRMED'].includes(previousStatus)) {
        for (const item of order.items) {
          const beforeProd = await Product.findOneAndUpdate(
            { _id: item.productId },
            { $inc: { stock: item.quantity, soldCount: -item.quantity } },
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
                  reason: `Order ${order.orderNumber} cancelled (${previousStatus}): ${reason}`,
                  orderId: order._id,
                  actionType: 'ORDER_RESTORE'
                }
              ],
              { session }
            );
          }
        }
        nextInventoryState = 'RESTORED';
      } else {
        // PACKED or ASSIGNED: route to inventory inspection instead of blind sellable restock
        await InventoryInspection.create(
          [
            {
              orderId: order._id,
              orderNumber: order.orderNumber,
              previousOrderStatus: previousStatus,
              items: order.items.map((i) => ({
                productId: i.productId,
                sku: i.skuSnapshot,
                name: i.nameSnapshot,
                quantity: i.quantity
              })),
              status: 'PENDING_INSPECTION'
            }
          ],
          { session }
        );
        nextInventoryState = 'PENDING_INSPECTION';
      }
    }

    await releaseCouponUsageInTx(order._id, session);

    order.status = 'CANCELLED';
    order.inventoryState = nextInventoryState;
    order.cancelReason = reason;
    order.reservationExpiresAt = null;
    if (order.deliveryVerification) {
      order.deliveryVerification.otpHash = null;
      order.deliveryVerification.otpCiphertext = null;
    }
    if (previousStatus === 'ASSIGNED') {
      if (order.deliveryPartnerId) {
        await DeliveryPartner.updateOne(
          { _id: order.deliveryPartnerId, activeDeliveriesCount: { $gt: 0 } },
          { $inc: { activeDeliveriesCount: -1 } },
          { session }
        );
      }
      order.deliveryPartnerId = null;
      order.assignmentStatus = 'UNASSIGNED';
    }
    if (order.paymentMethod === 'RAZORPAY' && order.paymentStatus === 'PAID') {
      order.reconciliationStatus = 'NEEDS_REFUND';
    }
    order.statusHistory.push({
      status: 'CANCELLED',
      changedByRole: actorRole,
      changedById: actorId ? actorId.toString() : null,
      note: reason,
      timestamp: now
    });

    await order.save({ session });

    await createNotification({
      audienceType: 'USER',
      targetRole: 'customer',
      targetUserId: order.userId,
      title: `Order ${order.orderNumber} Cancelled`,
      body: `Your order ${order.orderNumber} has been cancelled.`,
      type: 'ORDER_STATUS',
      data: { orderId: order._id.toString(), status: 'CANCELLED' },
      eventKey: `ORDER:${order._id.toString()}:CANCELLED`,
      session
    });

    if (actorRole === 'admin') {
      await recordAuditLog({
        actorRole: 'admin',
        actorId,
        action: 'ORDER_CANCELLED',
        resourceType: 'Order',
        resourceId: order._id.toString(),
        beforeState: { status: previousStatus },
        afterState: { status: 'CANCELLED', inventoryState: nextInventoryState },
        req,
        reason,
        session
      });
    }

    updatedOrder = order;
  });

  return updatedOrder.toSafeJSON();
}

async function listCustomerOrders(userId, { status, page = 1, limit = 20 } = {}) {
  const filter = { userId };
  if (status) {
    filter.status = status;
  }

  const skip = (page - 1) * limit;
  const [docs, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments(filter)
  ]);

  return {
    items: docs.map((d) => d.toSafeJSON()),
    meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) }
  };
}

async function getCustomerOrder(userId, orderId, env = null) {
  const order = await Order.findOne({ _id: orderId, userId });
  if (!order) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }

  const safeOrder = order.toSafeJSON();
  const activeTrackingStatuses = ['ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'];
  let tracking = null;

  if (activeTrackingStatuses.includes(order.status) && order.deliveryPartnerId) {
    const partner = await DeliveryPartner.findById(order.deliveryPartnerId);
    if (partner) {
      tracking = {
        partnerName: partner.name,
        partnerPhone: partner.phone,
        vehicleType: partner.vehicleType,
        currentLocation: partner.currentLocation
      };
    }
  }

  let deliveryOtp = null;
  const dv = order.deliveryVerification;
  if (
    order.status === 'OUT_FOR_DELIVERY' &&
    dv &&
    dv.otpCiphertext &&
    !dv.consumedAt &&
    dv.expiresAt &&
    dv.expiresAt > new Date() &&
    env &&
    env.OTP_HASH_SECRET
  ) {
    deliveryOtp = decryptDeliveryOtp({
      ciphertext: dv.otpCiphertext,
      masterSecret: env.OTP_HASH_SECRET
    });
  }

  return {
    ...safeOrder,
    tracking,
    deliveryOtp
  };
}

async function regenerateDeliveryOtp(userId, orderId, env) {
  return runInTransaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, userId }).session(session);
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }
    if (order.status !== 'OUT_FOR_DELIVERY') {
      throw ApiError.conflict(
        'Delivery OTP can only be regenerated while order is OUT_FOR_DELIVERY',
        'ORDER_NOT_OUT_FOR_DELIVERY'
      );
    }

    const dv = order.deliveryVerification || {};
    const maxRegenerations = dv.maxRegenerations || 3;
    const currentRegenCount = dv.regenerationCount || 0;
    if (currentRegenCount >= maxRegenerations) {
      throw ApiError.tooManyRequests(
        'Maximum OTP regeneration attempts reached for this delivery',
        'OTP_REGENERATION_LIMIT_REACHED'
      );
    }

    if (dv.lastRegeneratedAt) {
      const elapsedMs = Date.now() - new Date(dv.lastRegeneratedAt).getTime();
      if (elapsedMs < 60 * 1000) {
        throw ApiError.tooManyRequests(
          'Please wait 60 seconds before regenerating the delivery OTP',
          'OTP_COOLDOWN'
        );
      }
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

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 4 * 60 * 60 * 1000);

    order.deliveryVerification = {
      otpHash,
      otpCiphertext,
      expiresAt,
      attempts: 0,
      maxAttempts: dv.maxAttempts || 5,
      lockedUntil: null,
      consumedAt: null,
      regenerationCount: currentRegenCount + 1,
      maxRegenerations,
      lastRegeneratedAt: now
    };

    await order.save({ session });

    return {
      deliveryOtp: otp,
      expiresAt,
      regenerationCount: order.deliveryVerification.regenerationCount,
      maxRegenerations
    };
  });
}

async function reorderToCart(userId, orderId) {
  const order = await Order.findOne({ _id: orderId, userId });
  if (!order) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }

  const products = await Product.find({
    _id: { $in: order.items.map((i) => i.productId) },
    isActive: true
  });
  const productMap = new Map(products.map((p) => [p._id.toString(), p]));

  let cart = await Cart.findOne({ userId });
  if (!cart) {
    cart = new Cart({ userId, items: [] });
  }

  const skipped = [];
  for (const item of order.items) {
    const product = productMap.get(item.productId.toString());
    if (!product) {
      skipped.push({ name: item.nameSnapshot, reason: 'Product no longer available' });
      continue;
    }
    const available = Math.max(0, product.stock - product.reservedStock);
    if (available <= 0) {
      skipped.push({ name: product.name, reason: 'Out of stock' });
      continue;
    }

    const existing = cart.items.find((i) => i.productId.toString() === product._id.toString());
    const targetQty = Math.min(available, (existing ? existing.quantity : 0) + item.quantity);
    if (existing) {
      existing.quantity = targetQty;
    } else {
      cart.items.push({ productId: product._id, quantity: targetQty });
    }
    if (targetQty < item.quantity) {
      skipped.push({ name: product.name, reason: `Adjusted to available stock (${available})` });
    }
  }

  await cart.save();
  return { addedCount: cart.items.length, adjustments: skipped };
}

module.exports = {
  placeOrder,
  cancelOrder,
  releaseCouponUsageInTx,
  listCustomerOrders,
  getCustomerOrder,
  regenerateDeliveryOtp,
  reorderToCart
};
