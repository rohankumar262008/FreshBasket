const express = require('express');
const { createReconciliationController } = require('../controllers/reconciliation.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const { cancelOrderSchema } = require('../validators/order.validator');
const { refundOrderSchema, resolveInspectionSchema } = require('../validators/payment.validator');

function createAdminReconciliationRouter(env) {
  const router = express.Router();
  const controller = createReconciliationController(env);
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('admin'));

  router.get('/reconciliation', controller.listCases);
  router.post('/reconciliation/run', controller.runSweep);
  router.post('/orders/:orderId/refund', validate(refundOrderSchema), controller.initiateRefund);
  router.post('/orders/:orderId/cancel', validate(cancelOrderSchema), controller.adminCancelOrder);
  router.get('/inventory/inspections', controller.listInspections);
  router.post(
    '/inventory/inspections/:inspectionId/resolve',
    validate(resolveInspectionSchema),
    controller.resolveInspection
  );

  return router;
}

module.exports = { createAdminReconciliationRouter };
