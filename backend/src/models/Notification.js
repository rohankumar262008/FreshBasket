const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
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
      required: true,
      trim: true
    },
    body: {
      type: String,
      required: true,
      trim: true
    },
    type: {
      type: String,
      trim: true,
      default: 'GENERAL'
    },
    data: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    eventKey: {
      type: String,
      default: undefined
    },
    createdByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false
  }
);

notificationSchema.index({ audienceType: 1, targetRole: 1, targetUserId: 1, createdAt: -1 });
notificationSchema.index(
  { eventKey: 1 },
  { unique: true, partialFilterExpression: { eventKey: { $type: 'string' } } }
);

const Notification = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);

module.exports = { Notification };
