const express = require('express');
const { createAdminDispatchController } = require('../controllers/adminDispatch.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  partnerIdParamSchema,
  orderIdParamSchema,
  listPartnersSchema,
  createPartnerSchema,
  updatePartnerSchema,
  listAdminOrdersSchema,
  updateAdminOrderStatusSchema,
  assignOrderSchema,
  recordCodDepositSchema,
  recordDeliveryPayoutSchema,
  broadcastNotificationSchema
} = require('../validators/adminDispatch.validator');

function createAdminDispatchRouter(env) {
  const router = express.Router();
  const controller = createAdminDispatchController();
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('admin'));

  router.get('/delivery-partners', validate(listPartnersSchema), controller.listDeliveryPartners);
  router.post('/delivery-partners', validate(createPartnerSchema), controller.createDeliveryPartner);
  router.patch('/delivery-partners/:partnerId', validate(updatePartnerSchema), controller.updateDeliveryPartner);

  router.get('/delivery-partners/:partnerId/cod-summary', validate(partnerIdParamSchema), controller.getPartnerCodSummary);
  router.post(
    '/delivery-partners/:partnerId/cod-deposits',
    validate(recordCodDepositSchema),
    controller.recordCodDeposit
  );

  router.get('/delivery-partners/:partnerId/payouts', validate(partnerIdParamSchema), controller.getPartnerPayouts);
  router.post(
    '/delivery-partners/:partnerId/payouts',
    validate(recordDeliveryPayoutSchema),
    controller.recordDeliveryPayout
  );

  router.get('/orders', validate(listAdminOrdersSchema), controller.listOrders);
  router.get('/orders/:orderId', validate(orderIdParamSchema), controller.getOrderDetail);
  router.patch('/orders/:orderId/status', validate(updateAdminOrderStatusSchema), controller.updateOrderStatus);
  router.post('/orders/:orderId/assign', validate(assignOrderSchema), controller.assignOrder);

  router.post(
    '/notifications/broadcast',
    validate(broadcastNotificationSchema),
    controller.broadcastNotification
  );

  return router;
}

module.exports = { createAdminDispatchRouter };
