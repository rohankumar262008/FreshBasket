const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const updateProfileSchema = {
  body: z
    .object({
      name: z.string().trim().min(1).max(80).optional(),
      email: z.string().trim().email().max(120).optional().or(z.literal('')),
      avatarUrl: z.string().trim().url().max(500).optional().or(z.literal(''))
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one profile field must be provided'
    })
};

const registerFcmTokenSchema = {
  body: z.object({
    token: z.string().trim().min(10).max(512)
  })
};

const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180)
});

const createAddressSchema = {
  body: z.object({
    label: z.enum(['Home', 'Work', 'Other']).optional().default('Home'),
    recipientName: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(8).max(20),
    line1: z.string().trim().min(3).max(200),
    line2: z.string().trim().max(200).optional().default(''),
    landmark: z.string().trim().max(120).optional().default(''),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    postalCode: z.string().trim().min(4).max(16),
    location: locationSchema.optional(),
    isDefault: z.boolean().optional().default(false)
  })
};

const addressIdParamSchema = {
  addressId: z.string().regex(objectIdRegex, 'Invalid addressId')
};

const updateAddressSchema = {
  params: z.object(addressIdParamSchema),
  body: z
    .object({
      label: z.enum(['Home', 'Work', 'Other']).optional(),
      recipientName: z.string().trim().min(2).max(80).optional(),
      phone: z.string().trim().min(8).max(20).optional(),
      line1: z.string().trim().min(3).max(200).optional(),
      line2: z.string().trim().max(200).optional(),
      landmark: z.string().trim().max(120).optional(),
      city: z.string().trim().min(2).max(80).optional(),
      state: z.string().trim().min(2).max(80).optional(),
      postalCode: z.string().trim().min(4).max(16).optional(),
      location: locationSchema.nullable().optional(),
      isDefault: z.boolean().optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one address field must be provided'
    })
};

const deleteAddressSchema = {
  params: z.object(addressIdParamSchema)
};

const avatarSignatureSchema = {
  body: z.object({
    mimeType: z.string().trim().min(3).max(60),
    fileSizeBytes: z.number().int().min(1)
  })
};

const avatarVerifySchema = {
  body: z.object({
    publicId: z.string().trim().min(3).max(200)
  })
};

module.exports = {
  updateProfileSchema,
  avatarSignatureSchema,
  avatarVerifySchema,
  registerFcmTokenSchema,
  createAddressSchema,
  updateAddressSchema,
  deleteAddressSchema
};
