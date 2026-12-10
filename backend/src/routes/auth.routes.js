const express = require('express');
const { createAuthController } = require('../controllers/auth.controller');
const { validate } = require('../middlewares/validate');
const {
  otpRequestSchema,
  otpVerifySchema,
  deliveryLoginSchema,
  adminLoginSchema,
  refreshTokenSchema,
  logoutSchema
} = require('../validators/auth.validator');
const { createOtpIpRateLimiter, createOtpPhoneRateLimiter } = require('../middlewares/rateLimiter');
const {
  createAuthenticateMiddleware,
  authorize,
  createAdminCsrfMiddleware
} = require('../middlewares/auth');

function createAuthRouter(env) {
  const router = express.Router();
  const controller = createAuthController(env);
  const authenticate = createAuthenticateMiddleware(env);
  const verifyAdminCsrf = createAdminCsrfMiddleware(env);
  const otpIpLimiter = createOtpIpRateLimiter(env);
  const otpPhoneLimiter = createOtpPhoneRateLimiter(env);

  // Customer OTP auth (IP + phone rate-limited)
  router.post(
    '/customer/otp/request',
    otpIpLimiter,
    otpPhoneLimiter,
    validate(otpRequestSchema),
    controller.requestCustomerOtp
  );
  router.post(
    '/customer/otp/verify',
    otpIpLimiter,
    otpPhoneLimiter,
    validate(otpVerifySchema),
    controller.verifyCustomerOtp
  );

  // Delivery partner password login & mobile JSON token rotation
  router.post('/delivery/login', validate(deliveryLoginSchema), controller.loginDeliveryPartner);
  router.post('/refresh', validate(refreshTokenSchema), controller.refreshMobile);
  router.post('/logout', authenticate, validate(logoutSchema), controller.logoutMobile);

  // Admin browser cookie + CSRF auth
  router.post('/admin/login', validate(adminLoginSchema), controller.loginAdmin);
  router.post('/admin/refresh', verifyAdminCsrf, controller.refreshAdmin);
  router.post('/admin/logout', authenticate, authorize('admin'), verifyAdminCsrf, controller.logoutAdmin);

  // Current authenticated actor
  router.get('/me', authenticate, controller.me);

  return router;
}

module.exports = { createAuthRouter };
