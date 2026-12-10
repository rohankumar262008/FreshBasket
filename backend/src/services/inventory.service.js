const { Product } = require('../models/Product');
const { InventoryAdjustment } = require('../models/InventoryAdjustment');
const { runInTransaction } = require('../config/database');
const { recordAuditLog } = require('./audit.service');
const { escapeRegex } = require('../utils/slug');
const { ApiError } = require('../utils/ApiError');

async function listInventory({ q, lowStockOnly = false, page = 1, limit = 20 } = {}) {
  const filter = {};
  if (q) {
    const safeRegex = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: safeRegex }, { sku: safeRegex }];
  }

  if (lowStockOnly) {
    filter.$expr = {
      $lte: [{ $subtract: ['$stock', '$reservedStock'] }, '$lowStockThreshold']
    };
  }

  const skip = (page - 1) * limit;
  const [docs, total] = await Promise.all([
    Product.find(filter).sort({ stock: 1, updatedAt: -1 }).skip(skip).limit(limit),
    Product.countDocuments(filter)
  ]);

  return {
    items: docs.map((d) => ({
      productId: d._id.toString(),
      name: d.name,
      sku: d.sku,
      stock: d.stock,
      reservedStock: d.reservedStock,
      availableStock: Math.max(0, d.stock - d.reservedStock),
      lowStockThreshold: d.lowStockThreshold,
      isAvailable: d.isAvailable,
      isActive: d.isActive,
      updatedAt: d.updatedAt
    })),
    meta: {
      page,
      limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit)
    }
  };
}

async function getInventoryHistory(productId, { page = 1, limit = 20 } = {}) {
  const product = await Product.findById(productId);
  if (!product) {
    throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  }

  const skip = (page - 1) * limit;
  const [docs, total] = await Promise.all([
    InventoryAdjustment.find({ productId }).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
    InventoryAdjustment.countDocuments({ productId })
  ]);

  return {
    items: docs.map((d) => d.toSafeJSON()),
    meta: {
      page,
      limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit)
    }
  };
}

/**
 * Atomically adjusts stock inside a MongoDB Replica-Set transaction.
 * Prevents negative stock and prevents stock from dropping below reservedStock under concurrency.
 */
async function adjustInventory(productId, { type, quantityDelta, reason }, { adminId, req }) {
  let result;

  await runInTransaction(async (session) => {
    const existing = await Product.findById(productId, null, { session });
    if (!existing) {
      throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
    }

    const beforeDoc = await Product.findOneAndUpdate(
      {
        _id: productId,
        $expr: {
          $and: [
            { $gte: [{ $add: ['$stock', quantityDelta] }, 0] },
            { $gte: [{ $add: ['$stock', quantityDelta] }, '$reservedStock'] }
          ]
        }
      },
      { $inc: { stock: quantityDelta } },
      { session, returnDocument: 'before' }
    );

    if (!beforeDoc) {
      throw ApiError.conflict(
        'Insufficient stock: adjustment would cause negative stock or drop below reserved stock',
        'INSUFFICIENT_STOCK'
      );
    }

    const newStock = beforeDoc.stock + quantityDelta;
    const availableStock = newStock - beforeDoc.reservedStock;
    const shouldBeAvailable = beforeDoc.isActive ? availableStock > 0 : false;

    if (beforeDoc.isAvailable !== shouldBeAvailable) {
      await Product.updateOne(
        { _id: productId },
        { $set: { isAvailable: shouldBeAvailable } },
        { session }
      );
    }

    const [adjustment] = await InventoryAdjustment.create(
      [
        {
          productId,
          type,
          previousStock: beforeDoc.stock,
          quantityDelta,
          newStock,
          reservedStockSnapshot: beforeDoc.reservedStock,
          reason,
          adjustedByAdminId: adminId
        }
      ],
      { session }
    );

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'INVENTORY_ADJUSTED',
      resourceType: 'Product',
      resourceId: productId,
      beforeState: { stock: beforeDoc.stock, reservedStock: beforeDoc.reservedStock },
      afterState: { stock: newStock, reservedStock: beforeDoc.reservedStock, isAvailable: shouldBeAvailable },
      req,
      reason,
      session
    });

    result = {
      product: {
        id: productId,
        sku: beforeDoc.sku,
        stock: newStock,
        reservedStock: beforeDoc.reservedStock,
        availableStock,
        isAvailable: shouldBeAvailable
      },
      adjustment: adjustment.toSafeJSON()
    };
  });

  return result;
}

/**
 * Sets absolute physical stock inside a MongoDB Replica-Set transaction.
 */
async function setInventoryStock(productId, { stock, reason }, { adminId, req }) {
  let result;

  await runInTransaction(async (session) => {
    const existing = await Product.findById(productId, null, { session });
    if (!existing) {
      throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
    }

    if (stock < existing.reservedStock) {
      throw ApiError.conflict(
        `Stock (${stock}) cannot be lower than currently reserved stock (${existing.reservedStock})`,
        'INSUFFICIENT_STOCK'
      );
    }

    const quantityDelta = stock - existing.stock;
    const availableStock = stock - existing.reservedStock;
    const shouldBeAvailable = existing.isActive ? availableStock > 0 : false;

    await Product.updateOne(
      { _id: productId },
      { $set: { stock, isAvailable: shouldBeAvailable } },
      { session }
    );

    const [adjustment] = await InventoryAdjustment.create(
      [
        {
          productId,
          type: 'CORRECTION',
          previousStock: existing.stock,
          quantityDelta,
          newStock: stock,
          reservedStockSnapshot: existing.reservedStock,
          reason,
          adjustedByAdminId: adminId
        }
      ],
      { session }
    );

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'INVENTORY_SET',
      resourceType: 'Product',
      resourceId: productId,
      beforeState: { stock: existing.stock, reservedStock: existing.reservedStock },
      afterState: { stock, reservedStock: existing.reservedStock, isAvailable: shouldBeAvailable },
      req,
      reason,
      session
    });

    result = {
      product: {
        id: productId,
        sku: existing.sku,
        stock,
        reservedStock: existing.reservedStock,
        availableStock,
        isAvailable: shouldBeAvailable
      },
      adjustment: adjustment.toSafeJSON()
    };
  });

  return result;
}

module.exports = {
  listInventory,
  getInventoryHistory,
  adjustInventory,
  setInventoryStock
};
