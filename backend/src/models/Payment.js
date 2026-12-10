const mongoose = require('mongoose');

const refundEntrySchema = new mongoose.Schema(
  {
    idempotencyKey: { type: String, required: true },
    gatewayRefundId: { type: String, default: null },
    amountPaise: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ['REQUESTED', 'INITIATED', 'PROCESSED', 'FAILED'],
      required: true,
      default: 'REQUESTED'
    },
    reason: { type: String, default: '' },
    initiatedByAdminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    attemptCount: { type: Number, default: 1 },
    failureReason: { type: String, default: '' },
    requestedAt: { type: Date, default: Date.now },
    processedAt: { type: Date, default: null }
  },
  { _id: true }
);

const paymentSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    method: {
      type: String,
      enum: ['COD', 'RAZORPAY'],
      required: true
    },
    gatewayOrderId: {
      type: String,
      unique: true,
      sparse: true
    },
    gatewayPaymentId: {
      type: String,
      unique: true,
      sparse: true
    },
    gatewaySignature: {
      type: String,
      default: ''
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 0
    },
    currency: {
      type: String,
      default: 'INR'
    },
    status: {
      type: String,
      enum: [
        'CREATED',
        'PENDING_COLLECTION',
        'COLLECTED',
        'AUTHORIZED',
        'CAPTURED',
        'CAPTURED_AFTER_EXPIRY',
        'FAILED',
        'EXPIRED',
        'REFUNDED'
      ],
      required: true
    },
    refundedAmountPaise: {
      type: Number,
      default: 0,
      min: 0
    },
    refunds: {
      type: [refundEntrySchema],
      default: []
    },
    collectedByPartnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPartner',
      default: null
    },
    collectedAt: {
      type: Date,
      default: null
    },
    failureReason: {
      type: String,
      default: ''
    },
    rawWebhookPayload: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    verifiedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

paymentSchema.index({ orderId: 1 });
paymentSchema.index({ status: 1, createdAt: -1 });
paymentSchema.index(
  { 'refunds.gatewayRefundId': 1 },
  { unique: true, partialFilterExpression: { 'refunds.gatewayRefundId': { $type: 'string' } } }
);

const Payment = mongoose.models.Payment || mongoose.model('Payment', paymentSchema);

module.exports = { Payment };
