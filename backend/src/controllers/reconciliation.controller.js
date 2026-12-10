const reconciliationService = require('../services/reconciliation.service');
const orderService = require('../services/order.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createReconciliationController(env) {
  return {
    async listCases(req, res) {
      const page = Number(req.query.page) || 1;
      const limit = Math.min(100, Number(req.query.limit) || 20);
      const result = await reconciliationService.listReconciliationCases({ page, limit });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Reconciliation cases retrieved',
        data: { orders: result.items },
        meta: result.meta
      });
    },

    async runSweep(_req, res) {
      const result = await reconciliationService.runReconciliationSweep(env);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Reconciliation sweep completed',
        data: result
      });
    },

    async initiateRefund(req, res) {
      const result = await reconciliationService.initiateOrderRefund(
        req.params.orderId,
        {
          ...req.body,
          adminId: req.user.id,
          req
        },
        env
      );
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Refund processed/initiated',
        data: result
      });
    },

    async adminCancelOrder(req, res) {
      const order = await orderService.cancelOrder(req.params.orderId, {
        actorRole: 'admin',
        actorId: req.user.id,
        reason: req.body?.reason || 'Cancelled by admin',
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Order cancelled by admin',
        data: { order }
      });
    },

    async listInspections(req, res) {
      const page = Number(req.query.page) || 1;
      const limit = Math.min(100, Number(req.query.limit) || 20);
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const result = await reconciliationService.listInventoryInspections({ status, page, limit });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Inventory inspections retrieved',
        data: { inspections: result.items },
        meta: result.meta
      });
    },

    async resolveInspection(req, res) {
      const inspection = await reconciliationService.resolveInventoryInspection(
        req.params.inspectionId,
        req.body,
        { adminId: req.user.id, req }
      );
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Inventory inspection resolved',
        data: { inspection }
      });
    }
  };
}

module.exports = { createReconciliationController };
