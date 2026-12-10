const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      enum: ['RAZORPAY'],
      required: true
    },
    eventId: {
      type: String,
      required: true
    },
    eventType: {
      type: String,
      required: true
    },
    payloadHash: {
      type: String,
      required: true
    },
    status: {
      type: String,
      enum: ['PROCESSED', 'IGNORED_DUPLICATE', 'IGNORED_OUT_OF_ORDER', 'FAILED'],
      required: true
    },
    processedAt: {
      type: Date,
      default: Date.now
    },
    errorMessage: {
      type: String,
      default: ''
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

webhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });

const WebhookEvent = mongoose.models.WebhookEvent || mongoose.model('WebhookEvent', webhookEventSchema);

module.exports = { WebhookEvent };
