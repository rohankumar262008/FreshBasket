const mongoose = require('mongoose');

const ADJUSTMENT_TYPES = ['RESTOCK', 'DEDUCTION', 'CORRECTION', 'DAMAGE', 'RETURN'];

const inventoryAdjustmentSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true
    },
    type: {
      type: String,
      enum: ADJUSTMENT_TYPES,
      required: true
    },
    previousStock: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'previousStock must be an integer' }
    },
    quantityDelta: {
      type: Number,
      required: true,
      validate: { validator: Number.isInteger, message: 'quantityDelta must be an integer' }
    },
    newStock: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'newStock must be an integer' }
    },
    reservedStockSnapshot: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'reservedStockSnapshot must be an integer' }
    },
    reason: {
      type: String,
      required: true,
      trim: true
    },
    adjustedByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null
    },
    actionType: {
      type: String,
      trim: true,
      default: undefined
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false
  }
);

inventoryAdjustmentSchema.index({ productId: 1, createdAt: -1 });
inventoryAdjustmentSchema.index({ adjustedByAdminId: 1, createdAt: -1 });
inventoryAdjustmentSchema.index(
  { orderId: 1, productId: 1, actionType: 1 },
  { unique: true, partialFilterExpression: { orderId: { $type: 'objectId' }, actionType: { $type: 'string' } } }
);

inventoryAdjustmentSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    productId: this.productId.toString(),
    type: this.type,
    previousStock: this.previousStock,
    quantityDelta: this.quantityDelta,
    newStock: this.newStock,
    reservedStockSnapshot: this.reservedStockSnapshot,
    reason: this.reason,
    adjustedByAdminId: this.adjustedByAdminId ? this.adjustedByAdminId.toString() : null,
    orderId: this.orderId ? this.orderId.toString() : null,
    actionType: this.actionType || null,
    createdAt: this.createdAt
  };
};

const InventoryAdjustment =
  mongoose.models.InventoryAdjustment || mongoose.model('InventoryAdjustment', inventoryAdjustmentSchema);

module.exports = { InventoryAdjustment, ADJUSTMENT_TYPES };
