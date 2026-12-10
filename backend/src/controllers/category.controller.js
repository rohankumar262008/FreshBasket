const categoryService = require('../services/category.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createCategoryController() {
  return {
    async list(req, res) {
      const isAdmin = req.user?.role === 'admin';
      const query = req.validatedQuery || {};
      const categories = await categoryService.listCategories({
        parentId: query.parentId,
        includeInactive: isAdmin && Boolean(query.includeInactive)
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Categories retrieved',
        data: { categories }
      });
    },

    async getByIdOrSlug(req, res) {
      const isAdmin = req.user?.role === 'admin';
      const category = await categoryService.getCategoryByIdOrSlug(req.params.idOrSlug, {
        includeInactive: isAdmin
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Category retrieved',
        data: { category }
      });
    },

    async create(req, res) {
      const category = await categoryService.createCategory(req.body, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 201,
        message: 'Category created',
        data: { category }
      });
    },

    async update(req, res) {
      const category = await categoryService.updateCategory(req.params.id, req.body, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Category updated',
        data: { category }
      });
    },

    async deactivate(req, res) {
      const category = await categoryService.deactivateCategory(req.params.id, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Category deactivated',
        data: { category }
      });
    }
  };
}

module.exports = { createCategoryController };
