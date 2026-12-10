const express = require('express');
const { createCouponController } = require('../controllers/coupon.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  listCouponsAdminSchema,
  createCouponSchema,
  updateCouponSchema,
  couponIdParamSchema
} = require('../validators/coupon.validator');

function createCouponRouter(env) {
  const router = express.Router();
  const controller = createCouponController();
  const authenticate = createAuthenticateMiddleware(env);

  router.get('/available', authenticate, authorize('customer'), controller.listAvailable);

  return router;
}

function createAdminCouponRouter(env) {
  const router = express.Router();
  const controller = createCouponController();
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('admin'));
  router.get('/', validate(listCouponsAdminSchema), controller.listAdmin);
  router.post('/', validate(createCouponSchema), controller.create);
  router.patch('/:id', validate(updateCouponSchema), controller.update);
  router.delete('/:id', validate(couponIdParamSchema), controller.deactivate);

  return router;
}

module.exports = { createCouponRouter, createAdminCouponRouter };
