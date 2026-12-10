const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    label: {
      type: String,
      enum: ['Home', 'Work', 'Other'],
      default: 'Home'
    },
    recipientName: {
      type: String,
      required: true,
      trim: true
    },
    phone: {
      type: String,
      required: true,
      trim: true
    },
    line1: {
      type: String,
      required: true,
      trim: true
    },
    line2: {
      type: String,
      trim: true,
      default: ''
    },
    landmark: {
      type: String,
      trim: true,
      default: ''
    },
    city: {
      type: String,
      required: true,
      trim: true
    },
    state: {
      type: String,
      required: true,
      trim: true
    },
    postalCode: {
      type: String,
      required: true,
      trim: true
    },
    location: {
      type: {
        lat: { type: Number, required: true, min: -90, max: 90 },
        lng: { type: Number, required: true, min: -180, max: 180 }
      },
      default: undefined
    },
    isDefault: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

addressSchema.index({ userId: 1, isDefault: -1 });

addressSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    userId: this.userId.toString(),
    label: this.label,
    recipientName: this.recipientName,
    phone: this.phone,
    line1: this.line1,
    line2: this.line2,
    landmark: this.landmark,
    city: this.city,
    state: this.state,
    postalCode: this.postalCode,
    location: this.location
      ? { lat: this.location.lat, lng: this.location.lng }
      : null,
    isDefault: this.isDefault,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt
  };
};

const Address = mongoose.models.Address || mongoose.model('Address', addressSchema);

module.exports = { Address };
