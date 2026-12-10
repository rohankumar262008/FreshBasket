const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const partnerIdParamSchema = {
  params: z.object({
    partnerId: z.string().regex(objectIdRegex, 'Invalid delivery partner ID')
  })
};

const orderIdParamSchema = {
  params: z.object({
    orderId: z.string().regex(objectIdRegex, 'Invalid order ID')
  })
};

const listPartnersSchema = {
  query: z.object({
    isAvailable: z.enum(['true', 'false']).optional(),
    isActive: z.enum(['true', 'false']).optional(),
    isVerified: z.enum(['true', 'false']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
};

const createPartnerSchema = {
  body: z.object({
    name: z.string().trim().min(2).max(100),
    phone: z.string().trim().min(8).max(20),
    password: z.string().min(8).max(128),
    vehicleType: z.enum(['BIKE', 'SCOOTER', 'CYCLE', 'VAN']).default('BIKE'),
    vehicleNumber: z.string().trim().max(30).default(''),
    maxActiveDeliveries: z.number().int().min(1).max(10).default(3),
    isVerified: z.boolean().default(true),
    isActive: z.boolean().default(true)
  })
};

const updatePartnerSchema = {
  params: partnerIdParamSchema.params,
  body: z
    .object({
      name: z.string().trim().min(2).max(100).optional(),
      vehicleType: z.enum(['BIKE', 'SCOOTER', 'CYCLE', 'VAN']).optional(),
      vehicleNumber: z.string().trim().max(30).optional(),
      maxActiveDeliveries: z.number().int().min(1).max(10).optional(),
      isVerified: z.boolean().optional(),
      isActive: z.boolean().optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update'
    })
};

const listAdminOrdersSchema = {
  query: z.object({
    status: z
      .enum([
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

const updateAdminOrderStatusSchema = {
  params: orderIdParamSchema.params,
  body: z.object({
    status: z.enum(['CONFIRMED', 'PACKED']),
    note: z.string().trim().max(300).optional()
  })
};

const assignOrderSchema = {
  params: orderIdParamSchema.params,
  body: z.object({
    deliveryPartnerId: z.string().regex(objectIdRegex, 'Invalid delivery partner ID'),
    note: z.string().trim().max(300).optional()
  })
};

const recordCodDepositSchema = {
  params: partnerIdParamSchema.params,
  body: z.object({
    amountPaise: z.number().int().min(1),
    collectionIds: z.array(z.string().regex(objectIdRegex, 'Invalid collection ID')).min(1).max(100),
    referenceNumber: z.string().trim().min(3).max(80),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
    note: z.string().trim().max(300).optional()
  })
};

const recordDeliveryPayoutSchema = {
  params: partnerIdParamSchema.params,
  body: z.object({
    amountPaise: z.number().int().min(1),
    settlementIds: z.array(z.string().regex(objectIdRegex, 'Invalid settlement ID')).min(1).max(100),
    payoutRef: z.string().trim().min(3).max(80),
    method: z.enum(['BANK_TRANSFER', 'UPI', 'CASH']).default('BANK_TRANSFER'),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
    note: z.string().trim().max(300).optional()
  })
};

const broadcastNotificationSchema = {
  body: z.object({
    targetRole: z.enum(['all', 'customer', 'delivery_partner', 'admin']).default('all'),
    title: z.string().trim().min(2).max(160),
    body: z.string().trim().min(2).max(1000),
    type: z.string().trim().min(2).max(60).default('ANNOUNCEMENT'),
    data: z.record(z.string(), z.unknown()).optional()
  })
};

module.exports = {
  partnerIdParamSchema,
  orderIdParamSchema,
  listPartnersSchema,
  createPartnerSchema,
  updatePartnerSchema,
  listAdminOrdersSchema,
  updateAdminOrderStatusSchema,
  assignOrderSchema,
  recordCodDepositSchema,
  recordDeliveryPayoutSchema,
  broadcastNotificationSchema
};
