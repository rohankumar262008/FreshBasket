const { z } = require('zod');

const otpRequestSchema = {
  body: z.object({
    phone: z.string().trim().min(8).max(20),
    purpose: z.enum(['LOGIN', 'VERIFY']).optional().default('LOGIN')
  })
};

const otpVerifySchema = {
  body: z.object({
    phone: z.string().trim().min(8).max(20),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code'),
    name: z.string().trim().min(1).max(80).optional(),
    purpose: z.enum(['LOGIN', 'VERIFY']).optional().default('LOGIN')
  })
};

const deliveryLoginSchema = {
  body: z.object({
    identifier: z.string().trim().min(3).max(120),
    password: z.string().min(6).max(128)
  })
};

const adminLoginSchema = {
  body: z.object({
    email: z.string().trim().email().max(120),
    password: z.string().min(6).max(128)
  })
};

const refreshTokenSchema = {
  body: z.object({
    refreshToken: z.string().trim().min(16).max(512)
  })
};

const logoutSchema = {
  body: z
    .object({
      refreshToken: z.string().trim().min(16).max(512).optional(),
      allSessions: z.boolean().optional().default(false)
    })
    .refine((data) => data.allSessions || Boolean(data.refreshToken), {
      message: 'refreshToken is required unless allSessions is true'
    })
};

module.exports = {
  otpRequestSchema,
  otpVerifySchema,
  deliveryLoginSchema,
  adminLoginSchema,
  refreshTokenSchema,
  logoutSchema
};
