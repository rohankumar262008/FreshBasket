const productService = require('../services/product.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createProductController() {
  return {
    async list(req, res) {
      const isAdmin = req.user?.role === 'admin';
      const query = req.validatedQuery || {};
      const result = await productService.listProducts(query, { isAdmin });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Products retrieved',
        data: { products: result.items },
        meta: result.meta
      });
    },

    async getByIdOrSlug(req, res) {
      const isAdmin = req.user?.role === 'admin';
      const product = await productService.getProductByIdOrSlug(req.params.idOrSlug, { isAdmin });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Product retrieved',
        data: { product }
      });
    },

    async create(req, res) {
      const product = await productService.createProduct(req.body, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 201,
        message: 'Product created',
        data: { product }
      });
    },

    async update(req, res) {
      const product = await productService.updateProduct(req.params.id, req.body, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Product updated',
        data: { product }
      });
    },

    async deactivate(req, res) {
      const product = await productService.deactivateProduct(req.params.id, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Product deactivated',
        data: { product }
      });
    }
  };
}

module.exports = { createProductController };
