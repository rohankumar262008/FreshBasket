const mongoose = require('mongoose');

const couponUsageSchema = new mongoose.Schema(
  {
    couponId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Coupon',
      required: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      unique: true
    },
    status: {
      type: String,
      enum: ['RESERVED', 'CONFIRMED', 'RELEASED'],
      required: true
    },
    expiresAt: {
      type: Date,
      default: null
    },
    releasedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

couponUsageSchema.index({ couponId: 1, userId: 1, status: 1 });

const CouponUsage = mongoose.models.CouponUsage || mongoose.model('CouponUsage', couponUsageSchema);

module.exports = { CouponUsage };
