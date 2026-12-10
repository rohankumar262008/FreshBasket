const mongoose = require('mongoose');

const storeSettingsSchema = new mongoose.Schema(
  {
    singletonKey: {
      type: String,
      unique: true,
      default: 'DEFAULT'
    },
    deliveryFeePaise: {
      type: Number,
      default: 2900,
      min: 0,
      validate: { validator: Number.isInteger, message: 'deliveryFeePaise must be an integer' }
    },
    freeDeliveryThresholdPaise: {
      type: Number,
      default: 49900,
      min: 0,
      validate: { validator: Number.isInteger, message: 'freeDeliveryThresholdPaise must be an integer' }
    },
    taxRateBps: {
      type: Number,
      default: 0,
      min: 0,
      max: 10000,
      validate: { validator: Number.isInteger, message: 'taxRateBps must be an integer' }
    },
    deliveryTaxRateBps: {
      type: Number,
      default: 0,
      min: 0,
      max: 2800,
      validate: { validator: Number.isInteger, message: 'deliveryTaxRateBps must be an integer' }
    },
    defaultDeliveryFeePayoutPaise: {
      type: Number,
      default: 4000,
      min: 0,
      validate: { validator: Number.isInteger, message: 'defaultDeliveryFeePayoutPaise must be an integer' }
    },
    paymentReservationTtlMinutes: {
      type: Number,
      default: 15,
      min: 5,
      max: 60,
      validate: { validator: Number.isInteger, message: 'paymentReservationTtlMinutes must be an integer' }
    },
    supportPhone: {
      type: String,
      trim: true,
      default: '+91-1800-000-000'
    },
    supportEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: 'support@freshbasket.local'
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

const StoreSettings = mongoose.models.StoreSettings || mongoose.model('StoreSettings', storeSettingsSchema);

module.exports = { StoreSettings };
