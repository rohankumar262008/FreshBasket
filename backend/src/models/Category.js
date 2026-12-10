const mongoose = require('mongoose');

const categorySchema = new mongoose.Schema(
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
    image: {
      url: { type: String, trim: true, default: '' },
      publicId: { type: String, trim: true, default: '' }
    },
    parentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    displayOrder: {
      type: Number,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: 'displayOrder must be an integer'
      }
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

categorySchema.index({ parentId: 1, displayOrder: 1, isActive: 1 });
categorySchema.index({ isActive: 1, displayOrder: 1 });

categorySchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    name: this.name,
    slug: this.slug,
    description: this.description,
    image: {
      url: this.image?.url || '',
      publicId: this.image?.publicId || ''
    },
    parentId: this.parentId ? this.parentId.toString() : null,
    displayOrder: this.displayOrder,
    isActive: this.isActive,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt
  };
};

const Category = mongoose.models.Category || mongoose.model('Category', categorySchema);

module.exports = { Category };
