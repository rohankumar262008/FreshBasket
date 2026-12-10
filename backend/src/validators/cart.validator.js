const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const addCartItemSchema = {
  body: z.object({
    productId: z.string().regex(objectIdRegex, 'Invalid productId'),
    quantity: z.number().int().min(1).max(100)
  })
};

const updateCartItemSchema = {
  params: z.object({
    productId: z.string().regex(objectIdRegex, 'Invalid productId')
  }),
  body: z.object({
    quantity: z.number().int().min(0).max(100)
  })
};

const removeCartItemSchema = {
  params: z.object({
    productId: z.string().regex(objectIdRegex, 'Invalid productId')
  })
};

const applyCouponSchema = {
  body: z.object({
    code: z.string().trim().min(2).max(40)
  })
};

module.exports = {
  addCartItemSchema,
  updateCartItemSchema,
  removeCartItemSchema,
  applyCouponSchema
};
