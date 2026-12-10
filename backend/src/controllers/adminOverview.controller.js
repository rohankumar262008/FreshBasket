const { sendSuccess } = require('../utils/ApiResponse');
const adminOverviewService = require('../services/adminOverview.service');

function createAdminOverviewController() {
  return {
    async getDashboard(req, res) {
      const data = await adminOverviewService.getDashboardSummary(req.validatedQuery || req.query);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Admin dashboard summary retrieved',
        data
      });
    },

    async listCustomers(req, res) {
      const data = await adminOverviewService.listCustomers(req.validatedQuery || req.query);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Customers retrieved',
        data
      });
    },

    async getCustomerDetail(req, res) {
      const data = await adminOverviewService.getCustomerDetail(
        req.params.customerId,
        req.validatedQuery || req.query
      );
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Customer details retrieved',
        data
      });
    },

    async updateCustomerStatus(req, res) {
      const data = await adminOverviewService.updateCustomerStatus({
        customerId: req.params.customerId,
        isActive: req.body.isActive,
        reason: req.body.reason,
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: req.body.isActive ? 'Customer activated' : 'Customer deactivated',
        data
      });
    },

    async listAuditLogs(req, res) {
      const data = await adminOverviewService.listAuditLogs(req.validatedQuery || req.query);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Audit logs retrieved',
        data
      });
    }
  };
}

module.exports = { createAdminOverviewController };
