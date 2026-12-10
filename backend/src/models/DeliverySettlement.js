const mongoose = require('mongoose');

const deliverySettlementSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      unique: true
    },
    settlementRef: {
      type: String,
      required: true,
      unique: true
    },
    deliveryPartnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPartner',
      required: true
    },
    payoutAmountPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'payoutAmountPaise must be an integer' }
    },
    codCollectedPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, message: 'codCollectedPaise must be an integer' }
    },
    paymentMethod: {
      type: String,
      enum: ['COD', 'RAZORPAY'],
      required: true
    },
    payoutStatus: {
      type: String,
      enum: ['PENDING_PAYOUT', 'PAID'],
      default: 'PENDING_PAYOUT'
    },
    payoutId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPayout',
      default: null
    },
    settledAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

deliverySettlementSchema.index({ deliveryPartnerId: 1, payoutStatus: 1, settledAt: -1 });

deliverySettlementSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    orderId: this.orderId.toString(),
    settlementRef: this.settlementRef,
    deliveryPartnerId: this.deliveryPartnerId.toString(),
    payoutAmountPaise: this.payoutAmountPaise,
    codCollectedPaise: this.codCollectedPaise,
    paymentMethod: this.paymentMethod,
    payoutStatus: this.payoutStatus,
    payoutId: this.payoutId ? this.payoutId.toString() : null,
    settledAt: this.settledAt
  };
};

const DeliverySettlement =
  mongoose.models.DeliverySettlement || mongoose.model('DeliverySettlement', deliverySettlementSchema);

module.exports = { DeliverySettlement };
