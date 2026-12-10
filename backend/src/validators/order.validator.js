const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const placeOrderSchema = {
  body: z.object({
    addressId: z.string().regex(objectIdRegex, 'Invalid addressId'),
    paymentMethod: z.enum(['COD', 'RAZORPAY']),
    deliveryInstructions: z.string().trim().max(300).optional().default('')
  })
};

const listOrdersSchema = {
  query: z.object({
    status: z
      .enum([
        'AWAITING_PAYMENT',
        'PLACED',
        'CONFIRMED',
        'PACKED',
        'ASSIGNED',
        'PICKED_UP',
        'OUT_FOR_DELIVERY',
        'DELIVERED',
        'CANCELLED'
      ])
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
};

const orderIdParamSchema = {
  params: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid orderId')
  })
};

const cancelOrderSchema = {
  params: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid orderId')
  }),
  body: z.object({
    reason: z.string().trim().min(2).max(300).optional().default('Cancelled by customer')
  })
};

module.exports = {
  placeOrderSchema,
  listOrdersSchema,
  orderIdParamSchema,
  cancelOrderSchema
};
