const inventoryService = require('../services/inventory.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createInventoryController() {
  return {
    async list(req, res) {
      const query = req.validatedQuery || {};
      const result = await inventoryService.listInventory(query);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Inventory retrieved',
        data: { inventory: result.items },
        meta: result.meta
      });
    },

    async history(req, res) {
      const query = req.validatedQuery || {};
      const result = await inventoryService.getInventoryHistory(req.params.productId, query);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Inventory adjustment history retrieved',
        data: { adjustments: result.items },
        meta: result.meta
      });
    },

    async adjust(req, res) {
      const result = await inventoryService.adjustInventory(req.params.productId, req.body, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Inventory adjusted successfully',
        data: result
      });
    },

    async setStock(req, res) {
      const result = await inventoryService.setInventoryStock(req.params.productId, req.body, {
        adminId: req.user.id,
        req
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Inventory stock updated successfully',
        data: result
      });
    }
  };
}

module.exports = { createInventoryController };
