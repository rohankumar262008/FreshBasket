const express = require('express');
const { createCategoryController } = require('../controllers/category.controller');
const {
  createAuthenticateMiddleware,
  createOptionalAuthenticateMiddleware,
  authorize
} = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  listCategoriesSchema,
  getCategorySchema,
  createCategorySchema,
  updateCategorySchema,
  categoryIdParamSchema
} = require('../validators/category.validator');

function createCategoryRouter(env) {
  const router = express.Router();
  const controller = createCategoryController();
  const authenticate = createAuthenticateMiddleware(env);
  const optionalAuth = createOptionalAuthenticateMiddleware(env);

  // Public browsing
  router.get('/', optionalAuth, validate(listCategoriesSchema), controller.list);
  router.get('/:idOrSlug', optionalAuth, validate(getCategorySchema), controller.getByIdOrSlug);

  // Admin-only management
  router.post('/', authenticate, authorize('admin'), validate(createCategorySchema), controller.create);
  router.patch('/:id', authenticate, authorize('admin'), validate(updateCategorySchema), controller.update);
  router.patch(
    '/:id/deactivate',
    authenticate,
    authorize('admin'),
    validate(categoryIdParamSchema),
    controller.deactivate
  );
  router.delete('/:id', authenticate, authorize('admin'), validate(categoryIdParamSchema), controller.deactivate);

  return router;
}

module.exports = { createCategoryRouter };
