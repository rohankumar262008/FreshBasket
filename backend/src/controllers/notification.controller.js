const notificationService = require('../services/notification.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createNotificationController() {
  return {
    async list(req, res) {
      const page = Number(req.query.page) || 1;
      const limit = Math.min(100, Number(req.query.limit) || 20);
      const result = await notificationService.listUserNotifications({
        userId: req.user.id,
        role: req.user.role,
        userCreatedAt: req.user.actor.createdAt,
        page,
        limit
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Notifications retrieved',
        data: { notifications: result.items, unreadCount: result.unreadCount },
        meta: result.meta
      });
    },

    async markRead(req, res) {
      const receipt = await notificationService.markNotificationRead({
        notificationId: req.params.id,
        userId: req.user.id,
        role: req.user.role,
        userCreatedAt: req.user.actor.createdAt
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Notification marked as read',
        data: receipt
      });
    },

    async markAllRead(req, res) {
      const result = await notificationService.markAllNotificationsRead({
        userId: req.user.id,
        role: req.user.role,
        userCreatedAt: req.user.actor.createdAt
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'All notifications marked as read',
        data: result
      });
    }
  };
}

module.exports = { createNotificationController };
