const cartService = require('../services/cart.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createCartController() {
  return {
    async getCart(req, res) {
      const cart = await cartService.getCart(req.user.id);
      return sendSuccess(res, { statusCode: 200, message: 'Cart retrieved', data: { cart } });
    },

    async addItem(req, res) {
      const cart = await cartService.addItem(req.user.id, req.body);
      return sendSuccess(res, { statusCode: 200, message: 'Item added to cart', data: { cart } });
    },

    async updateItem(req, res) {
      const cart = await cartService.updateItemQuantity(
        req.user.id,
        req.params.productId,
        req.body.quantity
      );
      return sendSuccess(res, { statusCode: 200, message: 'Cart updated', data: { cart } });
    },

    async removeItem(req, res) {
      const cart = await cartService.removeItem(req.user.id, req.params.productId);
      return sendSuccess(res, { statusCode: 200, message: 'Item removed from cart', data: { cart } });
    },

    async clearCart(req, res) {
      const cart = await cartService.clearCart(req.user.id);
      return sendSuccess(res, { statusCode: 200, message: 'Cart cleared', data: { cart } });
    },

    async applyCoupon(req, res) {
      const cart = await cartService.applyCoupon(req.user.id, req.body.code);
      return sendSuccess(res, { statusCode: 200, message: 'Coupon applied', data: { cart } });
    },

    async removeCoupon(req, res) {
      const cart = await cartService.removeCoupon(req.user.id);
      return sendSuccess(res, { statusCode: 200, message: 'Coupon removed', data: { cart } });
    }
  };
}

module.exports = { createCartController };
