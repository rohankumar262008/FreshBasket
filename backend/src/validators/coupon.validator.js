const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const listCouponsAdminSchema = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
};

const createCouponSchema = {
  body: z.object({
    code: z.string().trim().min(2).max(40),
    description: z.string().trim().max(300).optional().default(''),
    discountType: z.enum(['PERCENTAGE', 'FLAT']),
    discountValue: z.number().int().min(1),
    maxDiscountAmountPaise: z.number().int().min(0).nullable().optional(),
    minOrderAmountPaise: z.number().int().min(0).optional().default(0),
    usageLimit: z.number().int().min(1).nullable().optional(),
    perUserLimit: z.number().int().min(1).optional().default(1),
    startsAt: z.coerce.date(),
    expiresAt: z.coerce.date(),
    isActive: z.boolean().optional().default(true)
  })
};

const updateCouponSchema = {
  params: z.object({
    id: z.string().regex(objectIdRegex, 'Invalid coupon id')
  }),
  body: z
    .object({
      code: z.string().trim().min(2).max(40).optional(),
      description: z.string().trim().max(300).optional(),
      discountType: z.enum(['PERCENTAGE', 'FLAT']).optional(),
      discountValue: z.number().int().min(1).optional(),
      maxDiscountAmountPaise: z.number().int().min(0).nullable().optional(),
      minOrderAmountPaise: z.number().int().min(0).optional(),
      usageLimit: z.number().int().min(1).nullable().optional(),
      perUserLimit: z.number().int().min(1).optional(),
      startsAt: z.coerce.date().optional(),
      expiresAt: z.coerce.date().optional(),
      isActive: z.boolean().optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided'
    })
};

const couponIdParamSchema = {
  params: z.object({
    id: z.string().regex(objectIdRegex, 'Invalid coupon id')
  })
};

module.exports = {
  listCouponsAdminSchema,
  createCouponSchema,
  updateCouponSchema,
  couponIdParamSchema
};
