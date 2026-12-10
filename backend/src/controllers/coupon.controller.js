const couponService = require('../services/coupon.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createCouponController() {
  return {
    async listAvailable(_req, res) {
      const coupons = await couponService.listAvailableCoupons();
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Available coupons retrieved',
        data: { coupons }
      });
    },

    async listAdmin(req, res) {
      const query = req.validatedQuery || {};
      const result = await couponService.listAllCouponsAdmin(query);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Coupons retrieved',
        data: { coupons: result.items },
        meta: result.meta
      });
    },

    async create(req, res) {
      const coupon = await couponService.createCoupon(req.body, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 201,
        message: 'Coupon created',
        data: { coupon }
      });
    },

    async update(req, res) {
      const coupon = await couponService.updateCoupon(req.params.id, req.body, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Coupon updated',
        data: { coupon }
      });
    },

    async deactivate(req, res) {
      const coupon = await couponService.deactivateCoupon(req.params.id, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Coupon deactivated',
        data: { coupon }
      });
    }
  };
}

module.exports = { createCouponController };
