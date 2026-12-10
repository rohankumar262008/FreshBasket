const mongoose = require('mongoose');

const deliveryPayoutSchema = new mongoose.Schema(
  {
    deliveryPartnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPartner',
      required: true
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: { validator: Number.isInteger, message: 'amountPaise must be a positive integer' }
    },
    payoutRef: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    idempotencyKey: {
      type: String,
      default: undefined
    },
    method: {
      type: String,
      enum: ['BANK_TRANSFER', 'UPI', 'CASH'],
      default: 'BANK_TRANSFER'
    },
    settlementIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'DeliverySettlement' }],
      required: true
    },
    processedByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      required: true
    },
    note: {
      type: String,
      trim: true,
      default: ''
    },
    paidAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

deliveryPayoutSchema.index({ deliveryPartnerId: 1, paidAt: -1 });
deliveryPayoutSchema.index(
  { deliveryPartnerId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

deliveryPayoutSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    deliveryPartnerId: this.deliveryPartnerId.toString(),
    amountPaise: this.amountPaise,
    payoutRef: this.payoutRef,
    method: this.method,
    settlementIds: this.settlementIds.map((id) => id.toString()),
    processedByAdminId: this.processedByAdminId.toString(),
    note: this.note,
    paidAt: this.paidAt
  };
};

const DeliveryPayout =
  mongoose.models.DeliveryPayout || mongoose.model('DeliveryPayout', deliveryPayoutSchema);

module.exports = { DeliveryPayout };
