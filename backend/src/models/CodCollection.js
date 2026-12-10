const mongoose = require('mongoose');

const codCollectionSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      unique: true
    },
    orderNumber: {
      type: String,
      required: true
    },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
      required: true
    },
    deliveryPartnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPartner',
      required: true
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'amountPaise must be an integer' }
    },
    status: {
      type: String,
      enum: ['COLLECTED_BY_PARTNER', 'DEPOSITED_TO_HUB'],
      default: 'COLLECTED_BY_PARTNER'
    },
    depositId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CodDeposit',
      default: null
    },
    collectedAt: {
      type: Date,
      required: true,
      default: Date.now
    },
    depositedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

codCollectionSchema.index({ deliveryPartnerId: 1, status: 1, collectedAt: -1 });

codCollectionSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    orderId: this.orderId.toString(),
    orderNumber: this.orderNumber,
    deliveryPartnerId: this.deliveryPartnerId.toString(),
    amountPaise: this.amountPaise,
    status: this.status,
    depositId: this.depositId ? this.depositId.toString() : null,
    collectedAt: this.collectedAt,
    depositedAt: this.depositedAt
  };
};

const CodCollection = mongoose.models.CodCollection || mongoose.model('CodCollection', codCollectionSchema);

module.exports = { CodCollection };
