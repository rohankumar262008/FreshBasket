const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    nameSnapshot: { type: String, required: true },
    skuSnapshot: { type: String, required: true },
    imageSnapshot: { type: String, default: '' },
    unitSnapshot: { type: String, required: true },
    unitPricePaise: { type: Number, required: true },
    gstRateBps: { type: Number, required: true, default: 0 },
    quantity: { type: Number, required: true, min: 1 },
    lineTotalPaise: { type: Number, required: true },
    discountSharePaise: { type: Number, required: true, default: 0 },
    taxableAmountPaise: { type: Number, required: true },
    taxPaise: { type: Number, required: true, default: 0 }
  },
  { _id: false }
);

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    changedByRole: { type: String, required: true },
    changedById: { type: String, default: null },
    note: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now }
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    deliveryPartnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPartner',
      default: null
    },
    idempotencyKey: {
      type: String,
      default: undefined
    },
    items: {
      type: [orderItemSchema],
      required: true
    },
    shippingAddressSnapshot: {
      label: { type: String, required: true },
      recipientName: { type: String, required: true },
      phone: { type: String, required: true },
      line1: { type: String, required: true },
      line2: { type: String, default: '' },
      landmark: { type: String, default: '' },
      city: { type: String, required: true },
      state: { type: String, required: true },
      postalCode: { type: String, required: true },
      location: {
        lat: { type: Number },
        lng: { type: Number }
      }
    },
    deliveryInstructions: {
      type: String,
      trim: true,
      default: ''
    },
    pricing: {
      subtotalPaise: { type: Number, required: true },
      discountPaise: { type: Number, required: true, default: 0 },
      discountedSubtotalPaise: { type: Number, required: true },
      deliveryFeePaise: { type: Number, required: true, default: 0 },
      deliveryTaxPaise: { type: Number, required: true, default: 0 },
      itemTaxPaise: { type: Number, required: true, default: 0 },
      taxPaise: { type: Number, required: true, default: 0 },
      totalAmountPaise: { type: Number, required: true }
    },
    couponSnapshot: {
      couponId: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', default: null },
      code: { type: String, default: null },
      discountType: { type: String, default: null },
      discountPaise: { type: Number, default: 0 }
    },
    paymentMethod: {
      type: String,
      enum: ['COD', 'RAZORPAY'],
      required: true
    },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'PAID', 'FAILED', 'REFUNDED'],
      default: 'PENDING'
    },
    status: {
      type: String,
      enum: [
        'AWAITING_PAYMENT',
        'PLACED',
        'CONFIRMED',
        'PACKED',
        'ASSIGNED',
        'PICKED_UP',
        'OUT_FOR_DELIVERY',
        'DELIVERED',
        'CANCELLED'
      ],
      required: true
    },
    inventoryState: {
      type: String,
      enum: ['NONE', 'RESERVED', 'DEDUCTED', 'RELEASED', 'PENDING_INSPECTION', 'RESTORED', 'WRITTEN_OFF'],
      default: 'NONE'
    },
    reservationExpiresAt: {
      type: Date,
      default: null
    },
    reconciliationStatus: {
      type: String,
      enum: ['NONE', 'NEEDS_REFUND', 'REFUND_INITIATED', 'AMOUNT_MISMATCH', 'RESOLVED'],
      default: 'NONE'
    },
    assignmentStatus: {
      type: String,
      enum: ['UNASSIGNED', 'PENDING_ACCEPTANCE', 'ACCEPTED', 'REJECTED'],
      default: 'UNASSIGNED'
    },
    acceptedAt: {
      type: Date,
      default: null
    },
    deliveryFeePayoutPaise: {
      type: Number,
      default: 0
    },
    cancelReason: {
      type: String,
      default: ''
    },
    deliveredAt: {
      type: Date,
      default: null
    },
    deliveryVerification: {
      otpHash: { type: String, default: null },
      otpCiphertext: { type: String, default: null },
      expiresAt: { type: Date, default: null },
      attempts: { type: Number, default: 0, min: 0 },
      maxAttempts: { type: Number, default: 5, min: 1 },
      lockedUntil: { type: Date, default: null },
      consumedAt: { type: Date, default: null },
      regenerationCount: { type: Number, default: 0, min: 0 },
      maxRegenerations: { type: Number, default: 3, min: 1 },
      lastRegeneratedAt: { type: Date, default: null }
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: []
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ deliveryPartnerId: 1, status: 1 });
orderSchema.index({ status: 1, reservationExpiresAt: 1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ reconciliationStatus: 1 });
orderSchema.index(
  { userId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

orderSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    orderNumber: this.orderNumber,
    userId: this.userId.toString(),
    deliveryPartnerId: this.deliveryPartnerId ? this.deliveryPartnerId.toString() : null,
    items: this.items.map((item) => ({
      productId: item.productId.toString(),
      name: item.nameSnapshot,
      sku: item.skuSnapshot,
      imageUrl: item.imageSnapshot,
      unit: item.unitSnapshot,
      unitPricePaise: item.unitPricePaise,
      gstRateBps: item.gstRateBps,
      quantity: item.quantity,
      lineTotalPaise: item.lineTotalPaise,
      discountSharePaise: item.discountSharePaise,
      taxableAmountPaise: item.taxableAmountPaise,
      taxPaise: item.taxPaise
    })),
    shippingAddress: this.shippingAddressSnapshot,
    deliveryInstructions: this.deliveryInstructions,
    pricing: this.pricing,
    coupon: this.couponSnapshot?.code
      ? {
          code: this.couponSnapshot.code,
          discountType: this.couponSnapshot.discountType,
          discountPaise: this.couponSnapshot.discountPaise
        }
      : null,
    paymentMethod: this.paymentMethod,
    paymentStatus: this.paymentStatus,
    status: this.status,
    inventoryState: this.inventoryState,
    reservationExpiresAt: this.reservationExpiresAt,
    reconciliationStatus: this.reconciliationStatus,
    assignmentStatus: this.assignmentStatus,
    cancelReason: this.cancelReason,
    deliveredAt: this.deliveredAt,
    statusHistory: this.statusHistory,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt
  };
};

const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);

module.exports = { Order };
