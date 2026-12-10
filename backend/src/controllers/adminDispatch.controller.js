const { sendSuccess } = require('../utils/ApiResponse');
const adminDispatchService = require('../services/adminDispatch.service');

function createAdminDispatchController() {
  return {
    async listDeliveryPartners(req, res) {
      const data = await adminDispatchService.listDeliveryPartners(req.validatedQuery || req.query);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Delivery partners retrieved',
        data
      });
    },

    async createDeliveryPartner(req, res) {
      const data = await adminDispatchService.createDeliveryPartner({
        payload: req.body,
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 201,
        message: 'Delivery partner created',
        data: { deliveryPartner: data }
      });
    },

    async updateDeliveryPartner(req, res) {
      const data = await adminDispatchService.updateDeliveryPartner({
        partnerId: req.params.partnerId,
        payload: req.body,
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Delivery partner updated',
        data: { deliveryPartner: data }
      });
    },

    async listOrders(req, res) {
      const data = await adminDispatchService.listAdminOrders(req.validatedQuery || req.query);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Admin orders retrieved',
        data
      });
    },

    async getOrderDetail(req, res) {
      const data = await adminDispatchService.getAdminOrderDetail(req.params.orderId);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Admin order retrieved',
        data: { order: data }
      });
    },

    async updateOrderStatus(req, res) {
      const data = await adminDispatchService.updateAdminOrderStatus({
        orderId: req.params.orderId,
        status: req.body.status,
        note: req.body.note,
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Order status updated',
        data: { order: data }
      });
    },

    async assignOrder(req, res) {
      const data = await adminDispatchService.assignOrderToPartner({
        orderId: req.params.orderId,
        deliveryPartnerId: req.body.deliveryPartnerId,
        note: req.body.note,
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Order assigned to delivery partner',
        data
      });
    },

    async getPartnerCodSummary(req, res) {
      const data = await adminDispatchService.getPartnerCodSummary(req.params.partnerId);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Delivery partner COD summary retrieved',
        data
      });
    },

    async recordCodDeposit(req, res) {
      const data = await adminDispatchService.recordCodDeposit({
        partnerId: req.params.partnerId,
        payload: req.body,
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: data.idempotent ? 200 : 201,
        message: data.idempotent ? 'COD deposit already recorded' : 'COD deposit recorded',
        data
      });
    },

    async getPartnerPayouts(req, res) {
      const data = await adminDispatchService.getPartnerPayouts(req.params.partnerId);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Delivery partner payout summary retrieved',
        data
      });
    },

    async recordDeliveryPayout(req, res) {
      const data = await adminDispatchService.recordDeliveryPayout({
        partnerId: req.params.partnerId,
        payload: req.body,
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: data.idempotent ? 200 : 201,
        message: data.idempotent ? 'Delivery payout already recorded' : 'Delivery payout recorded',
        data
      });
    },

    async broadcastNotification(req, res) {
      const data = await adminDispatchService.broadcastNotification({
        payload: req.body,
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 201,
        message: 'Notification broadcast created',
        data: { notification: data }
      });
    }
  };
}

module.exports = { createAdminDispatchController };
