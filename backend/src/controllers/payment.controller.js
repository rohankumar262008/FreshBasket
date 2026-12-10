const paymentService = require('../services/payment.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createPaymentController(env) {
  return {
    async createRazorpayOrder(req, res) {
      const data = await paymentService.createOrFetchRazorpayOrder(
        req.user.id,
        req.body.orderId,
        env
      );
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Razorpay order ready',
        data
      });
    },

    async verifyRazorpayPayment(req, res) {
      const data = await paymentService.verifyRazorpayPayment(req.user.id, req.body, env);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Payment verified and order confirmed',
        data
      });
    },

    async failRazorpayPayment(req, res) {
      const order = await paymentService.reportPaymentFailure(req.user.id, req.body);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Payment failure recorded',
        data: { order }
      });
    },

    async webhook(req, res) {
      const result = await paymentService.handleRazorpayWebhook(
        {
          rawBody: req.rawBody || Buffer.from(JSON.stringify(req.body || {})),
          signatureHeader: req.get('x-razorpay-signature'),
          headerEventId: req.get('x-razorpay-event-id')
        },
        env
      );
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Webhook processed',
        data: result
      });
    }
  };
}

module.exports = { createPaymentController };
