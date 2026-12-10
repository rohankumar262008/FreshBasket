const { z } = require('zod');
const { UNIT_TYPES } = require('../models/Product');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const productImageSchema = z.object({
  url: z.string().trim().min(1).max(500),
  publicId: z.string().trim().max(255).optional().default(''),
  alt: z.string().trim().max(160).optional().default('')
});

const listProductsSchema = {
  query: z.object({
    q: z.string().trim().max(120).optional(),
    categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId').optional(),
    subcategoryId: z.string().regex(objectIdRegex, 'Invalid subcategoryId').optional(),
    categorySlug: z.string().trim().max(120).optional(),
    minPricePaise: z.coerce.number().int().min(0).optional(),
    maxPricePaise: z.coerce.number().int().min(0).optional(),
    available: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    inStock: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    featured: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    isPopular: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    isBestSeller: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    isRecommended: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    unitType: z.enum(UNIT_TYPES).optional(),
    sort: z.enum(['price_asc', 'price_desc', 'newest', 'popular']).optional().default('newest'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    includeInactive: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true')
  })
};

const getProductSchema = {
  params: z.object({
    idOrSlug: z.string().trim().min(1).max(180)
  })
};

const createProductSchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(140),
      slug: z
        .string()
        .trim()
        .min(2)
        .max(160)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens')
        .optional(),
      description: z.string().trim().max(2000).optional().default(''),
      sku: z.string().trim().min(2).max(64),
      barcode: z.string().trim().min(4).max(64).optional(),
      categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId'),
      subcategoryId: z.string().regex(objectIdRegex, 'Invalid subcategoryId').nullable().optional(),
      images: z.array(productImageSchema).max(10).optional().default([]),
      unitType: z.enum(UNIT_TYPES),
      unitValue: z.number().positive().max(10000).optional().default(1),
      sellingPricePaise: z.number().int().min(0),
      mrpPaise: z.number().int().min(0).nullable().optional(),
      gstRateBps: z.number().int().min(0).max(2800).optional().default(0),
      hsnCode: z.string().trim().max(20).optional().default(''),
      stock: z.number().int().min(0).optional().default(0),
      lowStockThreshold: z.number().int().min(0).optional().default(5),
      isAvailable: z.boolean().optional(),
      isFeatured: z.boolean().optional().default(false),
      isPopular: z.boolean().optional().default(false),
      isBestSeller: z.boolean().optional().default(false),
      isRecommended: z.boolean().optional().default(false),
      tags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([])
    })
    .refine((data) => data.mrpPaise === undefined || data.mrpPaise === null || data.mrpPaise >= data.sellingPricePaise, {
      message: 'mrpPaise must be greater than or equal to sellingPricePaise',
      path: ['mrpPaise']
    })
};

const updateProductSchema = {
  params: z.object({
    id: z.string().regex(objectIdRegex, 'Invalid product id')
  }),
  body: z
    .object({
      name: z.string().trim().min(2).max(140).optional(),
      slug: z
        .string()
        .trim()
        .min(2)
        .max(160)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens')
        .optional(),
      description: z.string().trim().max(2000).optional(),
      sku: z.string().trim().min(2).max(64).optional(),
      barcode: z.string().trim().min(4).max(64).nullable().optional(),
      categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId').optional(),
      subcategoryId: z.string().regex(objectIdRegex, 'Invalid subcategoryId').nullable().optional(),
      images: z.array(productImageSchema).max(10).optional(),
      unitType: z.enum(UNIT_TYPES).optional(),
      unitValue: z.number().positive().max(10000).optional(),
      sellingPricePaise: z.number().int().min(0).optional(),
      mrpPaise: z.number().int().min(0).nullable().optional(),
      gstRateBps: z.number().int().min(0).max(2800).optional(),
      hsnCode: z.string().trim().max(20).optional(),
      lowStockThreshold: z.number().int().min(0).optional(),
      isAvailable: z.boolean().optional(),
      isFeatured: z.boolean().optional(),
      isPopular: z.boolean().optional(),
      isBestSeller: z.boolean().optional(),
      isRecommended: z.boolean().optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
      isActive: z.boolean().optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided'
    })
};

const productIdParamSchema = {
  params: z.object({
    id: z.string().regex(objectIdRegex, 'Invalid product id')
  })
};

module.exports = {
  listProductsSchema,
  getProductSchema,
  createProductSchema,
  updateProductSchema,
  productIdParamSchema
};
