const { z } = require('zod');
const { ADJUSTMENT_TYPES } = require('../models/InventoryAdjustment');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const listInventorySchema = {
  query: z.object({
    q: z.string().trim().max(120).optional(),
    lowStockOnly: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
};

const inventoryHistorySchema = {
  params: z.object({
    productId: z.string().regex(objectIdRegex, 'Invalid productId')
  }),
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
};

const adjustInventorySchema = {
  params: z.object({
    productId: z.string().regex(objectIdRegex, 'Invalid productId')
  }),
  body: z.object({
    type: z.enum(ADJUSTMENT_TYPES),
    quantityDelta: z
      .number()
      .int()
      .refine((v) => v !== 0, 'quantityDelta cannot be 0'),
    reason: z.string().trim().min(3).max(300)
  })
};

const setStockSchema = {
  params: z.object({
    productId: z.string().regex(objectIdRegex, 'Invalid productId')
  }),
  body: z.object({
    stock: z.number().int().min(0),
    reason: z.string().trim().min(3).max(300)
  })
};

module.exports = {
  listInventorySchema,
  inventoryHistorySchema,
  adjustInventorySchema,
  setStockSchema
};
