const mongoose = require('mongoose');

const mediaAssetSchema = new mongoose.Schema(
  {
    publicId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    folder: {
      type: String,
      enum: ['freshbasket/products', 'freshbasket/categories', 'freshbasket/avatars'],
      required: true
    },
    declaredMimeType: {
      type: String,
      required: true
    },
    verifiedFormat: {
      type: String,
      default: ''
    },
    verifiedBytes: {
      type: Number,
      default: 0
    },
    url: {
      type: String,
      default: ''
    },
    status: {
      type: String,
      enum: ['SIGNED', 'ATTACHED', 'DELETED'],
      default: 'SIGNED'
    },
    resourceType: {
      type: String,
      enum: ['Product', 'Category', 'User', null],
      default: null
    },
    resourceId: {
      type: String,
      default: null
    },
    uploadedByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null
    },
    uploadedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    expiresAt: {
      type: Date,
      required: true
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

mediaAssetSchema.index({ status: 1, expiresAt: 1 });
mediaAssetSchema.index({ resourceType: 1, resourceId: 1 });

const MediaAsset =
  mongoose.models.MediaAsset || mongoose.model('MediaAsset', mediaAssetSchema);

module.exports = { MediaAsset };
