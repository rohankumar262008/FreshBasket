const express = require('express');
const { createInventoryController } = require('../controllers/inventory.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  listInventorySchema,
  inventoryHistorySchema,
  adjustInventorySchema,
  setStockSchema
} = require('../validators/inventory.validator');

function createInventoryRouter(env) {
  const router = express.Router();
  const controller = createInventoryController();
  const authenticate = createAuthenticateMiddleware(env);

  // All inventory operations require admin authorization
  router.use(authenticate, authorize('admin'));

  router.get('/', validate(listInventorySchema), controller.list);
  router.get('/:productId/history', validate(inventoryHistorySchema), controller.history);
  router.post('/:productId/adjust', validate(adjustInventorySchema), controller.adjust);
  router.patch('/:productId', validate(setStockSchema), controller.setStock);

  return router;
}

module.exports = { createInventoryRouter };
