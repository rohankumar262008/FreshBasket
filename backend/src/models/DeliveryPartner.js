const mongoose = require('mongoose');

const deliveryPartnerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true
    },
    passwordHash: {
      type: String,
      required: true,
      select: false
    },
    vehicleType: {
      type: String,
      enum: ['BIKE', 'SCOOTER', 'BICYCLE', 'VAN'],
      default: 'BIKE'
    },
    vehicleNumber: {
      type: String,
      trim: true,
      default: ''
    },
    licenseNumber: {
      type: String,
      trim: true,
      default: ''
    },
    isAvailable: {
      type: Boolean,
      default: false
    },
    isVerified: {
      type: Boolean,
      default: false
    },
    isActive: {
      type: Boolean,
      default: true
    },
    maxActiveDeliveries: {
      type: Number,
      default: 3,
      min: 1,
      max: 20,
      validate: { validator: Number.isInteger, message: 'maxActiveDeliveries must be an integer' }
    },
    activeDeliveriesCount: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, message: 'activeDeliveriesCount must be an integer' }
    },
    currentLocation: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number],
        default: [0, 0]
      }
    },
    fcmTokens: {
      type: [String],
      default: []
    },
    earningsTotalPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'earningsTotalPaise must be an integer'
      }
    },
    pendingPayoutPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'pendingPayoutPaise must be an integer'
      }
    },
    paidOutTotalPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'paidOutTotalPaise must be an integer'
      }
    },
    codCashCollectedPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'codCashCollectedPaise must be an integer'
      }
    },
    codCashDepositedPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'codCashDepositedPaise must be an integer'
      }
    },
    codPendingDepositPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'codPendingDepositPaise must be an integer'
      }
    },
    completedDeliveries: {
      type: Number,
      default: 0,
      min: 0
    },
    lastLoginAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

deliveryPartnerSchema.index({ isAvailable: 1, isActive: 1 });
deliveryPartnerSchema.index({ currentLocation: '2dsphere' });

deliveryPartnerSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    role: 'delivery_partner',
    name: this.name,
    phone: this.phone,
    email: this.email || '',
    vehicleType: this.vehicleType,
    vehicleNumber: this.vehicleNumber,
    isAvailable: this.isAvailable,
    isVerified: this.isVerified,
    isActive: this.isActive,
    maxActiveDeliveries: this.maxActiveDeliveries,
    activeDeliveriesCount: this.activeDeliveriesCount,
    earningsTotalPaise: this.earningsTotalPaise,
    pendingPayoutPaise: this.pendingPayoutPaise,
    paidOutTotalPaise: this.paidOutTotalPaise,
    codCashCollectedPaise: this.codCashCollectedPaise,
    codCashDepositedPaise: this.codCashDepositedPaise,
    codPendingDepositPaise: this.codPendingDepositPaise,
    completedDeliveries: this.completedDeliveries,
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt
  };
};

const DeliveryPartner =
  mongoose.models.DeliveryPartner || mongoose.model('DeliveryPartner', deliveryPartnerSchema);

module.exports = { DeliveryPartner };
