const express = require('express');
const { createAdminOverviewController } = require('../controllers/adminOverview.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  dashboardQuerySchema,
  listCustomersSchema,
  customerDetailSchema,
  updateCustomerStatusSchema,
  listAuditLogsSchema
} = require('../validators/adminOverview.validator');

function createAdminOverviewRouter(env) {
  const router = express.Router();
  const controller = createAdminOverviewController();
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('admin'));

  router.get('/dashboard', validate(dashboardQuerySchema), controller.getDashboard);
  router.get('/customers', validate(listCustomersSchema), controller.listCustomers);
  router.get('/customers/:customerId', validate(customerDetailSchema), controller.getCustomerDetail);
  router.patch(
    '/customers/:customerId/status',
    validate(updateCustomerStatusSchema),
    controller.updateCustomerStatus
  );
  router.get('/audit-logs', validate(listAuditLogsSchema), controller.listAuditLogs);

  return router;
}

module.exports = { createAdminOverviewRouter };
