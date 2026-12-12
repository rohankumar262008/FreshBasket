const dotenv = require('dotenv');
const { z } = require('zod');

const booleanFlag = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0' || normalized === '') return false;
    throw new Error(`Invalid boolean value: ${val}`);
  });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    API_PREFIX: z
      .string()
      .trim()
      .min(1)
      .refine((v) => v.startsWith('/'), 'API_PREFIX must start with /')
      .default('/api/v1'),
    TRUST_PROXY: booleanFlag.default(false),

    MONGODB_URI: z.string().trim().optional().default(''),
    REQUIRE_REPLICA_SET: booleanFlag.default(true),

    CORS_ORIGINS: z
      .string()
      .trim()
      .default('http://localhost:5173,http://127.0.0.1:5173')
      .transform((val) =>
        val
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
      ),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
    JWT_ACCESS_EXPIRES_IN: z.string().trim().min(1).default('15m'),
    JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().min(1).max(365).default(30),

    COOKIE_SECURE: booleanFlag.default(false),
    COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),

    OTP_HASH_SECRET: z.string().min(32, 'OTP_HASH_SECRET must be at least 32 characters'),
    OTP_MODE: z.enum(['console', 'provider']).default('console'),
    OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
    OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(15).max(300).default(60),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(10).default(5),

    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
    RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).default(300),
    OTP_IP_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
    OTP_PHONE_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),

    PAYMENT_RESERVATION_TTL_MINUTES: z.coerce.number().int().min(5).max(60).default(15),

    CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(''),
    CLOUDINARY_API_KEY: z.string().trim().optional().default(''),
    CLOUDINARY_API_SECRET: z.string().trim().optional().default(''),
    RAZORPAY_KEY_ID: z.string().trim().optional().default(''),
    RAZORPAY_KEY_SECRET: z.string().trim().optional().default(''),
    RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional().default(''),
    FIREBASE_SERVICE_ACCOUNT_PATH: z.string().trim().optional().default(''),
    GOOGLE_MAPS_GEOCODING_API_KEY: z.string().trim().optional().default(''),
    GEOCODING_PROVIDER: z.enum(['disabled', 'nominatim', 'google']).optional(),
    NOMINATIM_BASE_URL: z.string().trim().url().default('https://nominatim.openstreetmap.org'),
    NOMINATIM_USER_AGENT: z.string().trim().optional().default(''),
    NOMINATIM_MIN_INTERVAL_MS: z.coerce.number().int().min(1000).max(10000).default(1000),
    NOMINATIM_MAX_QUEUE_WAIT_MS: z.coerce.number().int().min(1000).max(30000).default(5000),
    NOMINATIM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(15000).default(5000),
    GEOCODING_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(86400).default(86400),
    GEOCODING_CACHE_MAX_ENTRIES: z.coerce.number().int().min(0).max(10000).default(2000)
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== 'test' && !data.MONGODB_URI) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'MONGODB_URI is required outside test environment'
      });
    }

    if (data.CORS_ORIGINS.includes('*')) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'CORS_ORIGINS cannot contain wildcard "*" when credentialed requests are enabled'
      });
    }

    if (data.NODE_ENV === 'production' || data.NODE_ENV === 'staging') {
      const placeholderSecrets = ['replace_with_', 'changeme', 'secret123'];
      const secretFields = [
        ['JWT_ACCESS_SECRET', data.JWT_ACCESS_SECRET],
        ['JWT_REFRESH_SECRET', data.JWT_REFRESH_SECRET],
        ['OTP_HASH_SECRET', data.OTP_HASH_SECRET]
      ];
      for (const [name, value] of secretFields) {
        if (placeholderSecrets.some((prefix) => value.toLowerCase().includes(prefix))) {
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: `${name} cannot use placeholder text in ${data.NODE_ENV}`
          });
        }
      }

      if (!data.COOKIE_SECURE) {
        ctx.addIssue({
          code: 'custom',
          path: ['COOKIE_SECURE'],
          message: `COOKIE_SECURE must be true in ${data.NODE_ENV}`
        });
      }

      if (data.NODE_ENV === 'production' && data.OTP_MODE === 'console') {
        ctx.addIssue({
          code: 'custom',
          path: ['OTP_MODE'],
          message: 'OTP_MODE=console is forbidden in production'
        });
      }
    }

    if (data.GEOCODING_PROVIDER === 'nominatim') {
      const ua = data.NOMINATIM_USER_AGENT || '';
      const hasContact = ua.includes('@') || ua.includes('https://') || ua.includes('http://');
      const placeholderPatterns = [
        'example.com',
        'example.org',
        'placeholder',
        'changeme',
        'your-email',
        'your-domain',
        'replace_with_'
      ];
      const hasPlaceholder = placeholderPatterns.some((p) => ua.toLowerCase().includes(p));
      if (ua.length < 10 || !hasContact || hasPlaceholder) {
        ctx.addIssue({
          code: 'custom',
          path: ['NOMINATIM_USER_AGENT'],
          message:
            'NOMINATIM_USER_AGENT must be set with a real application name and contact email/URL (no placeholders) when GEOCODING_PROVIDER=nominatim'
        });
      }
    }
  });

let cachedEnv = null;

/**
 * Load and validate environment configuration. Fails fast on invalid or missing secrets.
 */
function loadEnv(source = process.env, { loadDotenv = true, forceReload = false } = {}) {
  if (cachedEnv && !forceReload && source === process.env) {
    return cachedEnv;
  }

  if (loadDotenv && source === process.env && process.env.NODE_ENV !== 'test') {
    dotenv.config();
  }

  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const frozen = Object.freeze({
    ...parsed.data,
    CORS_ORIGINS: Object.freeze([...parsed.data.CORS_ORIGINS])
  });

  if (source === process.env) {
    cachedEnv = frozen;
  }
  return frozen;
}

function resetEnvCache() {
  cachedEnv = null;
}

module.exports = {
  loadEnv,
  resetEnvCache,
  envSchema
};
