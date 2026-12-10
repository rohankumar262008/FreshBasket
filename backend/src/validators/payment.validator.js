const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const createGatewayOrderSchema = {
  body: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid orderId')
  })
};

const verifyRazorpaySchema = {
  body: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid orderId'),
    razorpayOrderId: z.string().trim().min(5).max(120),
    razorpayPaymentId: z.string().trim().min(5).max(120),
    razorpaySignature: z.string().trim().min(16).max(256)
  })
};

const failRazorpaySchema = {
  body: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid orderId'),
    razorpayOrderId: z.string().trim().min(5).max(120),
    reason: z.string().trim().max(300).optional().default('Payment failed'),
    abandonCheckout: z.boolean().optional().default(false)
  })
};

const refundOrderSchema = {
  params: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid orderId')
  }),
  body: z.object({
    amountPaise: z.number().int().min(1).optional(),
    reason: z.string().trim().min(3).max(300).optional().default('Admin initiated refund'),
    idempotencyKey: z.string().trim().min(6).max(100).optional()
  })
};

const resolveInspectionSchema = {
  params: z.object({
    inspectionId: z.string().regex(objectIdRegex, 'Invalid inspectionId')
  }),
  body: z.object({
    disposition: z.enum(['RESTOCK', 'WRITE_OFF']),
    note: z.string().trim().max(300).optional().default('')
  })
};

module.exports = {
  createGatewayOrderSchema,
  verifyRazorpaySchema,
  failRazorpaySchema,
  refundOrderSchema,
  resolveInspectionSchema
};
