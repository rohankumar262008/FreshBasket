const express = require('express');
const { createCartController } = require('../controllers/cart.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  addCartItemSchema,
  updateCartItemSchema,
  removeCartItemSchema,
  applyCouponSchema
} = require('../validators/cart.validator');

function createCartRouter(env) {
  const router = express.Router();
  const controller = createCartController();
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('customer'));

  router.get('/', controller.getCart);
  router.post('/items', validate(addCartItemSchema), controller.addItem);
  router.patch('/items/:productId', validate(updateCartItemSchema), controller.updateItem);
  router.delete('/items/:productId', validate(removeCartItemSchema), controller.removeItem);
  router.delete('/', controller.clearCart);
  router.post('/coupon', validate(applyCouponSchema), controller.applyCoupon);
  router.delete('/coupon', controller.removeCoupon);

  return router;
}

module.exports = { createCartRouter };
