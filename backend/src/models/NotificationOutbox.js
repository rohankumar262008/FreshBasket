const mongoose = require('mongoose');

const notificationOutboxSchema = new mongoose.Schema(
  {
    notificationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Notification',
      required: true
    },
    eventKey: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    audienceType: {
      type: String,
      enum: ['USER', 'ROLE', 'ALL'],
      required: true
    },
    targetRole: {
      type: String,
      enum: ['customer', 'delivery_partner', 'admin', null],
      default: null
    },
    targetUserId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null
    },
    title: {
      type: String,
      required: true
    },
    body: {
      type: String,
      required: true
    },
    data: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    status: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'SENT', 'FAILED', 'DEAD_LETTER'],
      default: 'PENDING'
    },
    attempts: {
      type: Number,
      default: 0
    },
    maxAttempts: {
      type: Number,
      default: 5
    },
    nextRetryAt: {
      type: Date,
      default: Date.now
    },
    leaseExpiresAt: {
      type: Date,
      default: null
    },
    lastError: {
      type: String,
      default: ''
    },
    sentAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

notificationOutboxSchema.index({ status: 1, nextRetryAt: 1 });

const NotificationOutbox =
  mongoose.models.NotificationOutbox ||
  mongoose.model('NotificationOutbox', notificationOutboxSchema);

module.exports = { NotificationOutbox };
