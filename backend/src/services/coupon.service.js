const { Coupon } = require('../models/Coupon');
const { recordAuditLog } = require('./audit.service');
const { ApiError } = require('../utils/ApiError');

async function listAvailableCoupons() {
  const now = new Date();
  const coupons = await Coupon.find({
    isActive: true,
    startsAt: { $lte: now },
    expiresAt: { $gt: now },
    $or: [
      { usageLimit: null },
      { $expr: { $lt: [{ $add: ['$usedCount', '$reservedCount'] }, '$usageLimit'] } }
    ]
  }).sort({ expiresAt: 1 });

  return coupons.map((c) => c.toSafeJSON());
}

async function listAllCouponsAdmin({ page = 1, limit = 20 } = {}) {
  const skip = (page - 1) * limit;
  const [docs, total] = await Promise.all([
    Coupon.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Coupon.countDocuments({})
  ]);
  return {
    items: docs.map((c) => c.toSafeJSON()),
    meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) }
  };
}

async function createCoupon(payload, { adminId, req }) {
  const code = payload.code.trim().toUpperCase();
  const existing = await Coupon.findOne({ code });
  if (existing) {
    throw ApiError.conflict(`Coupon '${code}' already exists`, 'DUPLICATE_COUPON');
  }

  if (payload.discountType === 'PERCENTAGE' && payload.discountValue > 100) {
    throw ApiError.validation('Percentage discount cannot exceed 100', [
      { field: 'discountValue', message: 'Must be between 1 and 100' }
    ]);
  }
  if (new Date(payload.expiresAt) <= new Date(payload.startsAt)) {
    throw ApiError.validation('expiresAt must be after startsAt', [
      { field: 'expiresAt', message: 'Must be later than startsAt' }
    ]);
  }

  const coupon = await Coupon.create({
    ...payload,
    code
  });

  await recordAuditLog({
    actorRole: 'admin',
    actorId: adminId,
    action: 'COUPON_CREATED',
    resourceType: 'Coupon',
    resourceId: coupon._id.toString(),
    afterState: coupon.toSafeJSON(),
    req
  });

  return coupon.toSafeJSON();
}

async function updateCoupon(id, updates, { adminId, req }) {
  const coupon = await Coupon.findById(id);
  if (!coupon) {
    throw ApiError.notFound('Coupon not found', 'COUPON_NOT_FOUND');
  }
  const beforeState = coupon.toSafeJSON();

  if (updates.code) {
    updates.code = updates.code.trim().toUpperCase();
    const dup = await Coupon.findOne({ code: updates.code, _id: { $ne: coupon._id } });
    if (dup) {
      throw ApiError.conflict(`Coupon '${updates.code}' already exists`, 'DUPLICATE_COUPON');
    }
  }

  Object.assign(coupon, updates);
  if (coupon.discountType === 'PERCENTAGE' && coupon.discountValue > 100) {
    throw ApiError.validation('Percentage discount cannot exceed 100', [
      { field: 'discountValue', message: 'Must be between 1 and 100' }
    ]);
  }

  await coupon.save();
  const afterState = coupon.toSafeJSON();

  await recordAuditLog({
    actorRole: 'admin',
    actorId: adminId,
    action: 'COUPON_UPDATED',
    resourceType: 'Coupon',
    resourceId: coupon._id.toString(),
    beforeState,
    afterState,
    req
  });

  return afterState;
}

async function deactivateCoupon(id, { adminId, req }) {
  return updateCoupon(id, { isActive: false }, { adminId, req });
}

module.exports = {
  listAvailableCoupons,
  listAllCouponsAdmin,
  createCoupon,
  updateCoupon,
  deactivateCoupon
};
