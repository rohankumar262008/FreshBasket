const express = require('express');
const { createPaymentController } = require('../controllers/payment.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  createGatewayOrderSchema,
  verifyRazorpaySchema,
  failRazorpaySchema
} = require('../validators/payment.validator');

function createPaymentRouter(env) {
  const router = express.Router();
  const controller = createPaymentController(env);
  const authenticate = createAuthenticateMiddleware(env);

  // Razorpay server-to-server webhook (signed via X-Razorpay-Signature on rawBody)
  router.post('/razorpay/webhook', controller.webhook);

  // Customer payment endpoints
  router.post(
    '/razorpay/create-order',
    authenticate,
    authorize('customer'),
    validate(createGatewayOrderSchema),
    controller.createRazorpayOrder
  );
  router.post(
    '/razorpay/verify',
    authenticate,
    authorize('customer'),
    validate(verifyRazorpaySchema),
    controller.verifyRazorpayPayment
  );
  router.post(
    '/razorpay/fail',
    authenticate,
    authorize('customer'),
    validate(failRazorpaySchema),
    controller.failRazorpayPayment
  );

  return router;
}

module.exports = { createPaymentRouter };
