const mongoose = require('mongoose');

const UNIT_TYPES = ['piece', 'kg', 'gram', 'litre', 'ml', 'pack'];

const productImageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, trim: true, default: '' },
    alt: { type: String, trim: true, default: '' }
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true
    },
    description: {
      type: String,
      trim: true,
      default: ''
    },
    sku: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true
    },
    barcode: {
      type: String,
      trim: true,
      unique: true,
      sparse: true
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true
    },
    subcategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    images: {
      type: [productImageSchema],
      default: []
    },
    unitType: {
      type: String,
      enum: UNIT_TYPES,
      required: true
    },
    unitValue: {
      type: Number,
      default: 1,
      min: 0.01
    },
    sellingPricePaise: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'sellingPricePaise must be an integer'
      }
    },
    mrpPaise: {
      type: Number,
      default: null,
      validate: {
        validator(val) {
          return val === null || val === undefined || (Number.isInteger(val) && val >= this.sellingPricePaise);
        },
        message: 'mrpPaise must be an integer greater than or equal to sellingPricePaise'
      }
    },
    gstRateBps: {
      type: Number,
      default: 0,
      min: 0,
      max: 2800,
      validate: {
        validator: Number.isInteger,
        message: 'gstRateBps must be an integer'
      }
    },
    hsnCode: {
      type: String,
      trim: true,
      default: ''
    },
    stock: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'stock must be a non-negative integer'
      }
    },
    reservedStock: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'reservedStock must be a non-negative integer'
      }
    },
    lowStockThreshold: {
      type: Number,
      default: 5,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'lowStockThreshold must be a non-negative integer'
      }
    },
    isAvailable: {
      type: Boolean,
      default: true
    },
    isFeatured: {
      type: Boolean,
      default: false
    },
    isPopular: {
      type: Boolean,
      default: false
    },
    isBestSeller: {
      type: Boolean,
      default: false
    },
    isRecommended: {
      type: Boolean,
      default: false
    },
    tags: {
      type: [String],
      default: []
    },
    soldCount: {
      type: Number,
      default: 0,
      min: 0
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

productSchema.index({ name: 'text', description: 'text', tags: 'text' });
productSchema.index({ categoryId: 1, isActive: 1, isAvailable: 1 });
productSchema.index({ subcategoryId: 1, isActive: 1 });
productSchema.index({ sellingPricePaise: 1, isActive: 1 });
productSchema.index({ isFeatured: 1, isActive: 1 });
productSchema.index({ soldCount: -1, createdAt: -1 });

productSchema.methods.toSafeJSON = function toSafeJSON() {
  const availableStock = Math.max(0, this.stock - this.reservedStock);
  const mrpPaise = this.mrpPaise ?? null;
  const discountPaise = mrpPaise !== null && mrpPaise > this.sellingPricePaise ? mrpPaise - this.sellingPricePaise : 0;
  const discountPercent =
    mrpPaise !== null && mrpPaise > 0 && discountPaise > 0
      ? Math.round((discountPaise / mrpPaise) * 100)
      : 0;

  return {
    id: this._id.toString(),
    name: this.name,
    slug: this.slug,
    description: this.description,
    sku: this.sku,
    barcode: this.barcode || null,
    categoryId: this.categoryId?._id ? this.categoryId._id.toString() : this.categoryId?.toString() || null,
    subcategoryId: this.subcategoryId?._id
      ? this.subcategoryId._id.toString()
      : this.subcategoryId?.toString() || null,
    images: (this.images || []).map((img) => ({
      url: img.url,
      publicId: img.publicId || '',
      alt: img.alt || ''
    })),
    unitType: this.unitType,
    unitValue: this.unitValue,
    sellingPricePaise: this.sellingPricePaise,
    mrpPaise,
    discountPaise,
    discountPercent,
    gstRateBps: this.gstRateBps ?? 0,
    hsnCode: this.hsnCode || '',
    stock: this.stock,
    reservedStock: this.reservedStock,
    availableStock,
    inStock: availableStock > 0,
    lowStockThreshold: this.lowStockThreshold,
    isAvailable: this.isAvailable,
    isFeatured: this.isFeatured,
    isPopular: this.isPopular,
    isBestSeller: this.isBestSeller,
    isRecommended: this.isRecommended,
    tags: this.tags,
    soldCount: this.soldCount,
    isActive: this.isActive,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt
  };
};

const Product = mongoose.models.Product || mongoose.model('Product', productSchema);

module.exports = { Product, UNIT_TYPES };
