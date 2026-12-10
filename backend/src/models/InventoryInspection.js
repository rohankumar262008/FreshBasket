const mongoose = require('mongoose');

const inspectionItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    sku: { type: String, required: true },
    name: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 }
  },
  { _id: false }
);

const inventoryInspectionSchema = new mongoose.Schema(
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
    previousOrderStatus: {
      type: String,
      enum: ['PACKED', 'ASSIGNED'],
      required: true
    },
    items: {
      type: [inspectionItemSchema],
      required: true
    },
    status: {
      type: String,
      enum: ['PENDING_INSPECTION', 'RESTOCKED', 'WRITTEN_OFF'],
      default: 'PENDING_INSPECTION'
    },
    resolutionNote: {
      type: String,
      default: ''
    },
    inspectedByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null
    },
    resolvedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

inventoryInspectionSchema.index({ status: 1, createdAt: -1 });

inventoryInspectionSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    orderId: this.orderId.toString(),
    orderNumber: this.orderNumber,
    previousOrderStatus: this.previousOrderStatus,
    items: this.items.map((i) => ({
      productId: i.productId.toString(),
      sku: i.sku,
      name: i.name,
      quantity: i.quantity
    })),
    status: this.status,
    resolutionNote: this.resolutionNote,
    inspectedByAdminId: this.inspectedByAdminId ? this.inspectedByAdminId.toString() : null,
    resolvedAt: this.resolvedAt,
    createdAt: this.createdAt
  };
};

const InventoryInspection =
  mongoose.models.InventoryInspection || mongoose.model('InventoryInspection', inventoryInspectionSchema);

module.exports = { InventoryInspection };
