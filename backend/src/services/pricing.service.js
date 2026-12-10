const { StoreSettings } = require('../models/StoreSettings');
const { Coupon } = require('../models/Coupon');
const { CouponUsage } = require('../models/CouponUsage');
const { ApiError } = require('../utils/ApiError');

async function getStoreSettings(session = null) {
  const opts = session ? { session } : {};
  let settings = await StoreSettings.findOne({ singletonKey: 'DEFAULT' }, null, opts);
  if (!settings) {
    settings = await StoreSettings.findOneAndUpdate(
      { singletonKey: 'DEFAULT' },
      { $setOnInsert: { singletonKey: 'DEFAULT' } },
      { upsert: true, returnDocument: 'after', ...(session ? { session } : {}) }
    );
  }
  return settings;
}

/**
 * Distributes totalDiscountPaise proportionally across line totals using largest-remainder
 * integer rounding so sum(shares) === totalDiscountPaise with zero rounding loss.
 */
function allocateDiscountProportionally(lineTotals, totalDiscountPaise) {
  if (totalDiscountPaise <= 0 || lineTotals.length === 0) {
    return lineTotals.map(() => 0);
  }
  const subtotal = lineTotals.reduce((acc, v) => acc + v, 0);
  if (subtotal <= 0) {
    return lineTotals.map(() => 0);
  }

  const shares = new Array(lineTotals.length).fill(0);
  const remainders = [];
  let allocated = 0;

  for (let i = 0; i < lineTotals.length; i++) {
    const exact = (lineTotals[i] * totalDiscountPaise) / subtotal;
    const floored = Math.floor(exact);
    shares[i] = floored;
    allocated += floored;
    remainders.push({ index: i, remainder: exact - floored });
  }

  let leftover = totalDiscountPaise - allocated;
  remainders.sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < remainders.length && leftover > 0; i++) {
    shares[remainders[i].index] += 1;
    leftover -= 1;
  }

  return shares;
}

/**
 * Validates a coupon against date window, minOrderAmountPaise, global & per-user limits.
 */
async function evaluateCoupon({ couponCode, subtotalPaise, userId, session = null }) {
  if (!couponCode) {
    return { coupon: null, discountPaise: 0, error: null };
  }

  const normalizedCode = couponCode.trim().toUpperCase();
  const opts = session ? { session } : {};
  const coupon = await Coupon.findOne({ code: normalizedCode }, null, opts);
  const now = new Date();

  if (!coupon || !coupon.isActive) {
    return { coupon: null, discountPaise: 0, error: 'Coupon is invalid or inactive' };
  }
  if (coupon.startsAt > now || coupon.expiresAt <= now) {
    return { coupon: null, discountPaise: 0, error: 'Coupon is not active at this time' };
  }
  if (subtotalPaise < coupon.minOrderAmountPaise) {
    return {
      coupon: null,
      discountPaise: 0,
      error: `Minimum order amount of ${coupon.minOrderAmountPaise} paise required`
    };
  }
  if (coupon.usageLimit !== null && coupon.usedCount + coupon.reservedCount >= coupon.usageLimit) {
    return { coupon: null, discountPaise: 0, error: 'Coupon usage limit reached' };
  }

  if (userId) {
    const userUses = await CouponUsage.countDocuments({
      couponId: coupon._id,
      userId,
      status: { $in: ['RESERVED', 'CONFIRMED'] }
    }).session(session || null);

    if (userUses >= coupon.perUserLimit) {
      return { coupon: null, discountPaise: 0, error: 'You have already reached the usage limit for this coupon' };
    }
  }

  let discountPaise = 0;
  if (coupon.discountType === 'FLAT') {
    discountPaise = Math.min(coupon.discountValue, subtotalPaise);
  } else {
    discountPaise = Math.round((subtotalPaise * coupon.discountValue) / 100);
    if (coupon.maxDiscountAmountPaise !== null && coupon.maxDiscountAmountPaise !== undefined) {
      discountPaise = Math.min(discountPaise, coupon.maxDiscountAmountPaise);
    }
    discountPaise = Math.min(discountPaise, subtotalPaise);
  }

  return { coupon, discountPaise, error: null };
}

/**
 * Authoritative server-side pricing engine (integer paise, proportional coupon discount, per-product GST).
 */
async function calculateOrderPricing({
  itemsWithProducts,
  couponCode = null,
  userId = null,
  strictCoupon = false,
  session = null
}) {
  const settings = await getStoreSettings(session);

  const lineTotals = itemsWithProducts.map(
    ({ product, quantity }) => product.sellingPricePaise * quantity
  );
  const subtotalPaise = lineTotals.reduce((acc, val) => acc + val, 0);

  const couponEval = await evaluateCoupon({ couponCode, subtotalPaise, userId, session });
  if (strictCoupon && couponCode && couponEval.error) {
    throw ApiError.badRequest(couponEval.error, [], 'INVALID_COUPON');
  }

  const discountPaise = couponEval.error ? 0 : couponEval.discountPaise;
  const discountShares = allocateDiscountProportionally(lineTotals, discountPaise);

  let itemTaxPaise = 0;
  const pricedItems = itemsWithProducts.map(({ product, quantity }, idx) => {
    const lineTotalPaise = lineTotals[idx];
    const discountSharePaise = discountShares[idx];
    const taxableAmountPaise = Math.max(0, lineTotalPaise - discountSharePaise);
    const gstRateBps = product.gstRateBps ?? 0;
    const taxPaise = Math.round((taxableAmountPaise * gstRateBps) / 10000);
    itemTaxPaise += taxPaise;

    return {
      product,
      quantity,
      unitPricePaise: product.sellingPricePaise,
      gstRateBps,
      lineTotalPaise,
      discountSharePaise,
      taxableAmountPaise,
      taxPaise
    };
  });

  const discountedSubtotalPaise = Math.max(0, subtotalPaise - discountPaise);
  const deliveryFeePaise =
    subtotalPaise === 0 || discountedSubtotalPaise >= settings.freeDeliveryThresholdPaise
      ? 0
      : settings.deliveryFeePaise;

  const deliveryTaxPaise = Math.round((deliveryFeePaise * (settings.deliveryTaxRateBps || 0)) / 10000);
  const taxPaise = itemTaxPaise + deliveryTaxPaise;
  const totalAmountPaise = discountedSubtotalPaise + deliveryFeePaise + taxPaise;

  return {
    pricedItems,
    coupon: couponEval.error ? null : couponEval.coupon,
    couponError: couponEval.error,
    settings,
    pricing: {
      subtotalPaise,
      discountPaise,
      discountedSubtotalPaise,
      deliveryFeePaise,
      deliveryTaxPaise,
      itemTaxPaise,
      taxPaise,
      totalAmountPaise
    }
  };
}

module.exports = {
  getStoreSettings,
  allocateDiscountProportionally,
  evaluateCoupon,
  calculateOrderPricing
};
