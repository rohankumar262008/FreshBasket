const { Order } = require('../models/Order');
const { Payment } = require('../models/Payment');
const { User } = require('../models/User');
const { Product } = require('../models/Product');
const { RefreshToken } = require('../models/RefreshToken');
const { AuditLog } = require('../models/AuditLog');
const { runInTransaction } = require('../config/database');
const { recordAuditLog } = require('./audit.service');
const { ApiError } = require('../utils/ApiError');

const REPORTING_TIMEZONE = 'Asia/Kolkata';
const ELIGIBLE_REVENUE_PAYMENT_STATUSES = ['CAPTURED', 'COLLECTED', 'REFUNDED'];
const SENSITIVE_KEY_PATTERN = /password|token|secret|otp|hash|signature|cipher/i;

function formatIstDateKey(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: REPORTING_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function getIstWindowStart(days) {
  const todayIst = formatIstDateKey(new Date());
  const todayMidnightIst = new Date(`${todayIst}T00:00:00.000+05:30`);
  const start = new Date(todayMidnightIst.getTime() - (days - 1) * 24 * 60 * 60 * 1000);

  const dateKeys = [];
  for (let i = 0; i < days; i += 1) {
    const dayDate = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
    dateKeys.push(formatIstDateKey(dayDate));
  }
  return { start, dateKeys };
}

function sanitizeAuditPayload(value) {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeAuditPayload);
  }
  const clean = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }
    clean[key] = sanitizeAuditPayload(val);
  }
  return clean;
}

function toSafeCustomer(user) {
  return {
    id: user._id.toString(),
    phone: user.phone,
    name: user.name,
    email: user.email,
    isPhoneVerified: user.isPhoneVerified,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt
  };
}

async function getDashboardSummary({ days = 7 } = {}) {
  const { start, dateKeys } = getIstWindowStart(days);

  const [
    paymentTotalsAgg,
    dailySalesAgg,
    totalOrders,
    pendingOrders,
    activeDeliveries,
    reconciliationAlertsCount,
    totalCustomers,
    totalActiveProducts,
    lowStockProductsCount
  ] = await Promise.all([
    Payment.aggregate([
      { $match: { status: { $in: ELIGIBLE_REVENUE_PAYMENT_STATUSES } } },
      {
        $group: {
          _id: null,
          grossSalesPaise: { $sum: '$amountPaise' },
          refundsTotalPaise: { $sum: '$refundedAmountPaise' },
          capturedPaymentsCount: { $sum: 1 }
        }
      }
    ]),
    Payment.aggregate([
      {
        $match: {
          status: { $in: ELIGIBLE_REVENUE_PAYMENT_STATUSES },
          createdAt: { $gte: start }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$createdAt',
              timezone: REPORTING_TIMEZONE
            }
          },
          grossSalesPaise: { $sum: '$amountPaise' },
          refundsTotalPaise: { $sum: '$refundedAmountPaise' },
          paymentCount: { $sum: 1 }
        }
      }
    ]),
    Order.countDocuments({}),
    Order.countDocuments({ status: { $in: ['PLACED', 'CONFIRMED', 'PACKED'] } }),
    Order.countDocuments({ status: { $in: ['ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] } }),
    Order.countDocuments({
      reconciliationStatus: { $in: ['NEEDS_REFUND', 'REFUND_INITIATED', 'AMOUNT_MISMATCH'] }
    }),
    User.countDocuments({}),
    Product.countDocuments({ isActive: true }),
    Product.countDocuments({
      isActive: true,
      $expr: {
        $lte: [{ $subtract: ['$stock', '$reservedStock'] }, '$lowStockThreshold']
      }
    })
  ]);

  const totals = paymentTotalsAgg[0] || {
    grossSalesPaise: 0,
    refundsTotalPaise: 0,
    capturedPaymentsCount: 0
  };
  const grossSalesPaise = totals.grossSalesPaise || 0;
  const refundsTotalPaise = totals.refundsTotalPaise || 0;
  const netRevenuePaise = grossSalesPaise - refundsTotalPaise;

  const dailyMap = new Map(dailySalesAgg.map((entry) => [entry._id, entry]));
  const dailySales = dateKeys.map((date) => {
    const row = dailyMap.get(date);
    const dayGross = row ? row.grossSalesPaise : 0;
    const dayRefunds = row ? row.refundsTotalPaise : 0;
    return {
      date,
      grossSalesPaise: dayGross,
      refundsTotalPaise: dayRefunds,
      netRevenuePaise: dayGross - dayRefunds,
      paymentCount: row ? row.paymentCount : 0
    };
  });

  return {
    reportingTimezone: REPORTING_TIMEZONE,
    windowDays: days,
    kpis: {
      totalOrders,
      pendingOrders,
      activeDeliveries,
      reconciliationAlertsCount,
      totalCustomers,
      totalActiveProducts,
      lowStockProductsCount,
      grossSalesPaise,
      refundsTotalPaise,
      netRevenuePaise,
      capturedPaymentsCount: totals.capturedPaymentsCount || 0
    },
    dailySales
  };
}

async function listCustomers({ search, isActive, page = 1, limit = 20 } = {}) {
  const filter = {};
  if (isActive !== undefined) {
    filter.isActive = isActive === 'true';
  }
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: regex }, { phone: regex }, { email: regex }];
  }

  const skip = (page - 1) * limit;
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter)
  ]);

  const userIds = users.map((u) => u._id);
  const orderStatsAgg =
    userIds.length > 0
      ? await Order.aggregate([
          { $match: { userId: { $in: userIds } } },
          {
            $group: {
              _id: '$userId',
              orderCount: { $sum: 1 },
              totalSpentPaise: {
                $sum: {
                  $cond: [{ $ne: ['$status', 'CANCELLED'] }, '$pricing.totalAmountPaise', 0]
                }
              }
            }
          }
        ])
      : [];

  const statsMap = new Map(orderStatsAgg.map((row) => [row._id.toString(), row]));

  return {
    customers: users.map((u) => {
      const stats = statsMap.get(u._id.toString());
      return {
        ...toSafeCustomer(u),
        orderCount: stats ? stats.orderCount : 0,
        totalSpentPaise: stats ? stats.totalSpentPaise : 0
      };
    }),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1
    }
  };
}

async function getCustomerDetail(customerId, { page = 1, limit = 20 } = {}) {
  const user = await User.findById(customerId);
  if (!user) {
    throw ApiError.notFound('Customer not found', 'CUSTOMER_NOT_FOUND');
  }

  const skip = (page - 1) * limit;
  const [orders, totalOrders] = await Promise.all([
    Order.find({ userId: customerId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments({ userId: customerId })
  ]);

  return {
    customer: toSafeCustomer(user),
    orders: orders.map((o) => o.toSafeJSON()),
    pagination: {
      page,
      limit,
      total: totalOrders,
      totalPages: Math.ceil(totalOrders / limit) || 1
    }
  };
}

async function updateCustomerStatus({ customerId, isActive, reason = '', adminId, req }) {
  const updated = await runInTransaction(async (session) => {
    const user = await User.findById(customerId).session(session);
    if (!user) {
      throw ApiError.notFound('Customer not found', 'CUSTOMER_NOT_FOUND');
    }

    const beforeIsActive = user.isActive;
    user.isActive = isActive;
    await user.save({ session });

    let revokedSessionsCount = 0;
    if (!isActive) {
      const revokeResult = await RefreshToken.updateMany(
        { subjectId: user._id, subjectRole: 'customer', revokedAt: null },
        { $set: { revokedAt: new Date() } },
        { session }
      );
      revokedSessionsCount = revokeResult.modifiedCount || 0;
    }

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: isActive ? 'CUSTOMER_ACTIVATED' : 'CUSTOMER_DEACTIVATED',
      resourceType: 'User',
      resourceId: user._id.toString(),
      beforeState: { isActive: beforeIsActive },
      afterState: { isActive, revokedSessionsCount },
      req,
      reason,
      session
    });

    return { user, revokedSessionsCount };
  });

  return {
    customer: toSafeCustomer(updated.user),
    revokedSessionsCount: updated.revokedSessionsCount
  };
}

async function listAuditLogs({ action, resourceType, from, to, page = 1, limit = 20 } = {}) {
  const filter = {};
  if (action) filter.action = action;
  if (resourceType) filter.resourceType = resourceType;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) filter.createdAt.$lte = new Date(to);
  }

  const skip = (page - 1) * limit;
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    AuditLog.countDocuments(filter)
  ]);

  return {
    logs: logs.map((entry) => ({
      id: entry._id.toString(),
      actorRole: entry.actorRole,
      actorId: entry.actorId ? entry.actorId.toString() : null,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      beforeState: sanitizeAuditPayload(entry.beforeState),
      afterState: sanitizeAuditPayload(entry.afterState),
      metadata: entry.metadata,
      createdAt: entry.createdAt
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1
    }
  };
}

module.exports = {
  getDashboardSummary,
  listCustomers,
  getCustomerDetail,
  updateCustomerStatus,
  listAuditLogs
};
