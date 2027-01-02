const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const imageSchema = z.object({
  url: z.string().trim().min(1).max(500),
  publicId: z.string().trim().max(255).optional().default('')
});

const updateImageSchema = z
  .object({
    url: z.string().trim().max(500),
    publicId: z.string().trim().max(255).optional().default('')
  })
  .nullable();

const listCategoriesSchema = {
  query: z.object({
    parentId: z.string().trim().optional(),
    includeInactive: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true')
  })
};

const getCategorySchema = {
  params: z.object({
    idOrSlug: z.string().trim().min(1).max(160)
  })
};

const createCategorySchema = {
  body: z.object({
    name: z.string().trim().min(2).max(80),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(100)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens')
      .optional(),
    description: z.string().trim().max(500).optional().default(''),
    image: imageSchema.optional(),
    parentId: z.string().regex(objectIdRegex, 'Invalid parentId').nullable().optional(),
    displayOrder: z.number().int().min(0).max(10000).optional().default(0),
    isActive: z.boolean().optional().default(true)
  })
};

const updateCategorySchema = {
  params: z.object({
    id: z.string().regex(objectIdRegex, 'Invalid category id')
  }),
  body: z
    .object({
      name: z.string().trim().min(2).max(80).optional(),
      slug: z
        .string()
        .trim()
        .min(2)
        .max(100)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens')
        .optional(),
      description: z.string().trim().max(500).optional(),
      image: updateImageSchema.optional(),
      parentId: z.string().regex(objectIdRegex, 'Invalid parentId').nullable().optional(),
      displayOrder: z.number().int().min(0).max(10000).optional(),
      isActive: z.boolean().optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided'
    })
};

const categoryIdParamSchema = {
  params: z.object({
    id: z.string().regex(objectIdRegex, 'Invalid category id')
  })
};

module.exports = {
  listCategoriesSchema,
  getCategorySchema,
  createCategorySchema,
  updateCategorySchema,
  categoryIdParamSchema
};
