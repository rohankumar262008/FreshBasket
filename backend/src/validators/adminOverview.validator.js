const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const dashboardQuerySchema = {
  query: z.object({
    days: z.coerce
      .number()
      .int()
      .refine((v) => [7, 14, 30].includes(v), {
        message: 'days must be 7, 14, or 30'
      })
      .default(7)
  })
};

const listCustomersSchema = {
  query: z.object({
    search: z.string().trim().max(100).optional(),
    isActive: z.enum(['true', 'false']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
};

const customerDetailSchema = {
  params: z.object({
    customerId: z.string().regex(objectIdRegex, 'Invalid customer ID')
  }),
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
};

const updateCustomerStatusSchema = {
  params: z.object({
    customerId: z.string().regex(objectIdRegex, 'Invalid customer ID')
  }),
  body: z.object({
    isActive: z.boolean(),
    reason: z.string().trim().max(300).optional()
  })
};

const listAuditLogsSchema = {
  query: z.object({
    action: z.string().trim().max(80).optional(),
    resourceType: z.string().trim().max(60).optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
};

module.exports = {
  dashboardQuerySchema,
  listCustomersSchema,
  customerDetailSchema,
  updateCustomerStatusSchema,
  listAuditLogsSchema
};
