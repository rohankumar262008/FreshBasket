const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const toggleAvailabilitySchema = {
  body: z.object({
    isAvailable: z.boolean()
  })
};

const updateLocationSchema = {
  body: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180)
  })
};

const registerFcmSchema = {
  body: z.object({
    token: z.string().trim().min(10).max(512)
  })
};

const orderIdParamSchema = {
  params: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid orderId')
  })
};

const respondAssignmentSchema = {
  params: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid orderId')
  }),
  body: z.object({
    action: z.enum(['ACCEPT', 'REJECT']),
    reason: z.string().trim().max(300).optional().default('')
  })
};

const updateDeliveryStatusSchema = {
  params: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid orderId')
  }),
  body: z.object({
    status: z.enum(['PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED']),
    deliveryOtp: z.string().trim().regex(/^\d{6}$/, 'deliveryOtp must be a 6-digit code').optional(),
    cashCollectedConfirmed: z.boolean().optional()
  })
};

module.exports = {
  toggleAvailabilitySchema,
  updateLocationSchema,
  registerFcmSchema,
  orderIdParamSchema,
  respondAssignmentSchema,
  updateDeliveryStatusSchema
};
