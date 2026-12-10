const mongoose = require('mongoose');

const notificationReceiptSchema = new mongoose.Schema(
  {
    notificationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Notification',
      required: true
    },
    recipientRole: {
      type: String,
      enum: ['customer', 'delivery_partner', 'admin'],
      required: true
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true
    },
    isRead: {
      type: Boolean,
      default: false
    },
    readAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

notificationReceiptSchema.index(
  { notificationId: 1, recipientRole: 1, recipientId: 1 },
  { unique: true }
);
notificationReceiptSchema.index({ recipientRole: 1, recipientId: 1, isRead: 1 });

const NotificationReceipt =
  mongoose.models.NotificationReceipt || mongoose.model('NotificationReceipt', notificationReceiptSchema);

module.exports = { NotificationReceipt };
