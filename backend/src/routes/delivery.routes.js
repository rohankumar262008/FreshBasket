const express = require('express');
const { createDeliveryController } = require('../controllers/delivery.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  toggleAvailabilitySchema,
  updateLocationSchema,
  registerFcmSchema,
  orderIdParamSchema,
  respondAssignmentSchema,
  updateDeliveryStatusSchema
} = require('../validators/delivery.validator');

function createDeliveryRouter(env) {
  const router = express.Router();
  const controller = createDeliveryController(env);
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('delivery_partner'));

  router.get('/profile', controller.getProfile);
  router.patch('/availability', validate(toggleAvailabilitySchema), controller.toggleAvailability);
  router.patch('/location', validate(updateLocationSchema), controller.updateLocation);
  router.post('/fcm-token', validate(registerFcmSchema), controller.registerFcmToken);
  router.delete('/fcm-token', validate(registerFcmSchema), controller.unregisterFcmToken);

  router.get('/orders', controller.listOrders);
  router.get('/orders/:orderId', validate(orderIdParamSchema), controller.getOrderDetail);
  router.post(
    '/orders/:orderId/respond',
    validate(respondAssignmentSchema),
    controller.respondToAssignment
  );
  router.patch(
    '/orders/:orderId/status',
    validate(updateDeliveryStatusSchema),
    controller.updateOrderStatus
  );

  router.get('/history', controller.getHistory);
  router.get('/earnings', controller.getEarnings);

  return router;
}

module.exports = { createDeliveryRouter };
