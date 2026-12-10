const deliveryService = require('../services/delivery.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createDeliveryController(env) {
  return {
    async getProfile(req, res) {
      const profile = await deliveryService.getProfile(req.user.id);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Delivery partner profile retrieved',
        data: { deliveryPartner: profile }
      });
    },

    async toggleAvailability(req, res) {
      const partner = await deliveryService.setAvailability(req.user.id, req.body.isAvailable);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Availability updated',
        data: { deliveryPartner: partner }
      });
    },

    async updateLocation(req, res) {
      const location = await deliveryService.updateLocation(req.user.id, req.body);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Location updated',
        data: { location }
      });
    },

    async registerFcmToken(req, res) {
      const data = await deliveryService.registerFcmToken(req.user.id, req.body.token);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'FCM token registered',
        data
      });
    },

    async unregisterFcmToken(req, res) {
      const data = await deliveryService.unregisterFcmToken(req.user.id, req.body.token);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'FCM token unregistered',
        data
      });
    },

    async listOrders(req, res) {
      const orders = await deliveryService.listAssignedOrders(req.user.id);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Assigned orders retrieved',
        data: { orders }
      });
    },

    async getOrderDetail(req, res) {
      const order = await deliveryService.getAssignedOrderDetail(req.user.id, req.params.orderId);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Assigned order retrieved',
        data: { order }
      });
    },

    async respondToAssignment(req, res) {
      const order = await deliveryService.respondToAssignment(req.user.id, req.params.orderId, req.body);
      return sendSuccess(res, {
        statusCode: 200,
        message: `Assignment ${req.body.action === 'ACCEPT' ? 'accepted' : 'rejected'}`,
        data: { order }
      });
    },

    async updateOrderStatus(req, res) {
      const order = await deliveryService.updateDeliveryStatus(
        req.user.id,
        req.params.orderId,
        req.body,
        env
      );
      return sendSuccess(res, {
        statusCode: 200,
        message: `Order status updated to ${order.status}`,
        data: { order }
      });
    },

    async getHistory(req, res) {
      const page = Number(req.query.page) || 1;
      const limit = Math.min(100, Number(req.query.limit) || 20);
      const result = await deliveryService.getDeliveryHistory(req.user.id, { page, limit });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Delivery history retrieved',
        data: { orders: result.items },
        meta: result.meta
      });
    },

    async getEarnings(req, res) {
      const earnings = await deliveryService.getEarningsSummary(req.user.id);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Earnings summary retrieved',
        data: { earnings }
      });
    }
  };
}

module.exports = { createDeliveryController };
