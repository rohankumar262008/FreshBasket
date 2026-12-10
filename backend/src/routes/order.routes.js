const express = require('express');
const { createOrderController } = require('../controllers/order.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  placeOrderSchema,
  listOrdersSchema,
  orderIdParamSchema,
  cancelOrderSchema
} = require('../validators/order.validator');

function createOrderRouter(env) {
  const router = express.Router();
  const controller = createOrderController(env);
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('customer'));

  router.post('/', validate(placeOrderSchema), controller.placeOrder);
  router.get('/', validate(listOrdersSchema), controller.listOrders);
  router.get('/:orderId', validate(orderIdParamSchema), controller.getOrder);
  router.post(
    '/:orderId/delivery-otp/regenerate',
    validate(orderIdParamSchema),
    controller.regenerateDeliveryOtp
  );
  router.post('/:orderId/cancel', validate(cancelOrderSchema), controller.cancelOrder);
  router.post('/:orderId/reorder', validate(orderIdParamSchema), controller.reorder);

  return router;
}

module.exports = { createOrderRouter };
