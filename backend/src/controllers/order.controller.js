const orderService = require('../services/order.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createOrderController(env) {
  return {
    async placeOrder(req, res) {
      const idempotencyKey = req.get('idempotency-key') || null;
      const result = await orderService.placeOrder(
        req.user.id,
        {
          ...req.body,
          idempotencyKey
        },
        env
      );

      return sendSuccess(res, {
        statusCode: result.idempotentReplay ? 200 : 201,
        message: result.idempotentReplay ? 'Order already placed (idempotent replay)' : 'Order placed successfully',
        data: result
      });
    },

    async listOrders(req, res) {
      const query = req.validatedQuery || {};
      const result = await orderService.listCustomerOrders(req.user.id, query);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Orders retrieved',
        data: { orders: result.items },
        meta: result.meta
      });
    },

    async getOrder(req, res) {
      const order = await orderService.getCustomerOrder(req.user.id, req.params.orderId, env);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Order retrieved',
        data: { order }
      });
    },

    async regenerateDeliveryOtp(req, res) {
      const data = await orderService.regenerateDeliveryOtp(req.user.id, req.params.orderId, env);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Delivery OTP regenerated',
        data
      });
    },

    async cancelOrder(req, res) {
      const order = await orderService.cancelOrder(req.params.orderId, {
        actorRole: 'customer',
        actorId: req.user.id,
        reason: req.body?.reason,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Order cancelled',
        data: { order }
      });
    },

    async reorder(req, res) {
      const data = await orderService.reorderToCart(req.user.id, req.params.orderId);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Order items added to cart',
        data
      });
    }
  };
}

module.exports = { createOrderController };
