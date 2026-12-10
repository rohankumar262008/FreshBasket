const mongoose = require('mongoose');

const couponSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true
    },
    description: {
      type: String,
      trim: true,
      default: ''
    },
    discountType: {
      type: String,
      enum: ['PERCENTAGE', 'FLAT'],
      required: true
    },
    discountValue: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'discountValue must be a positive integer'
      }
    },
    maxDiscountAmountPaise: {
      type: Number,
      default: null,
      validate: {
        validator(val) {
          return val === null || val === undefined || (Number.isInteger(val) && val >= 0);
        },
        message: 'maxDiscountAmountPaise must be a non-negative integer'
      }
    },
    minOrderAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'minOrderAmountPaise must be a non-negative integer'
      }
    },
    usageLimit: {
      type: Number,
      default: null,
      validate: {
        validator(val) {
          return val === null || val === undefined || (Number.isInteger(val) && val >= 1);
        },
        message: 'usageLimit must be a positive integer'
      }
    },
    usedCount: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, message: 'usedCount must be an integer' }
    },
    reservedCount: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, message: 'reservedCount must be an integer' }
    },
    perUserLimit: {
      type: Number,
      default: 1,
      min: 1,
      validate: { validator: Number.isInteger, message: 'perUserLimit must be a positive integer' }
    },
    startsAt: {
      type: Date,
      required: true
    },
    expiresAt: {
      type: Date,
      required: true
    },
    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

couponSchema.index({ isActive: 1, expiresAt: 1 });

couponSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    code: this.code,
    description: this.description,
    discountType: this.discountType,
    discountValue: this.discountValue,
    maxDiscountAmountPaise: this.maxDiscountAmountPaise ?? null,
    minOrderAmountPaise: this.minOrderAmountPaise,
    usageLimit: this.usageLimit ?? null,
    usedCount: this.usedCount,
    reservedCount: this.reservedCount,
    perUserLimit: this.perUserLimit,
    startsAt: this.startsAt,
    expiresAt: this.expiresAt,
    isActive: this.isActive,
    createdAt: this.createdAt
  };
};

const Coupon = mongoose.models.Coupon || mongoose.model('Coupon', couponSchema);

module.exports = { Coupon };
