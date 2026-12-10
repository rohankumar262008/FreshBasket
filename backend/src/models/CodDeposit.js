const mongoose = require('mongoose');

const codDepositSchema = new mongoose.Schema(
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
    collectionIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'CodCollection' }],
      required: true
    },
    referenceNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    idempotencyKey: {
      type: String,
      default: undefined
    },
    confirmedByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      required: true
    },
    note: {
      type: String,
      trim: true,
      default: ''
    },
    depositedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

codDepositSchema.index({ deliveryPartnerId: 1, depositedAt: -1 });
codDepositSchema.index(
  { deliveryPartnerId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

codDepositSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    deliveryPartnerId: this.deliveryPartnerId.toString(),
    amountPaise: this.amountPaise,
    collectionIds: this.collectionIds.map((id) => id.toString()),
    referenceNumber: this.referenceNumber,
    confirmedByAdminId: this.confirmedByAdminId.toString(),
    note: this.note,
    depositedAt: this.depositedAt
  };
};

const CodDeposit = mongoose.models.CodDeposit || mongoose.model('CodDeposit', codDepositSchema);

module.exports = { CodDeposit };
