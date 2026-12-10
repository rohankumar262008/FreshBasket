const express = require('express');
const { createProductController } = require('../controllers/product.controller');
const {
  createAuthenticateMiddleware,
  createOptionalAuthenticateMiddleware,
  authorize
} = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  listProductsSchema,
  getProductSchema,
  createProductSchema,
  updateProductSchema,
  productIdParamSchema
} = require('../validators/product.validator');

function createProductRouter(env) {
  const router = express.Router();
  const controller = createProductController();
  const authenticate = createAuthenticateMiddleware(env);
  const optionalAuth = createOptionalAuthenticateMiddleware(env);

  // Public catalog search, filtering, sorting, pagination
  router.get('/', optionalAuth, validate(listProductsSchema), controller.list);
  router.get('/:idOrSlug', optionalAuth, validate(getProductSchema), controller.getByIdOrSlug);

  // Admin-only product CRUD
  router.post('/', authenticate, authorize('admin'), validate(createProductSchema), controller.create);
  router.patch('/:id', authenticate, authorize('admin'), validate(updateProductSchema), controller.update);
  router.patch(
    '/:id/deactivate',
    authenticate,
    authorize('admin'),
    validate(productIdParamSchema),
    controller.deactivate
  );
  router.delete('/:id', authenticate, authorize('admin'), validate(productIdParamSchema), controller.deactivate);

  return router;
}

module.exports = { createProductRouter };
