const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

function rateLimitHandler(code = 'RATE_LIMITED', message = 'Too many requests, please try again later') {
  return (_req, res) => {
    res.status(429).json({
      success: false,
      message,
      error: {
        code,
        details: []
      }
    });
  };
}

/**
 * Global IP-based API rate limiter.
 */
function createGlobalRateLimiter(env) {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => req.path === `${env.API_PREFIX}/health`,
    handler: rateLimitHandler('RATE_LIMITED', 'Too many requests from this IP, please try again later')
  });
}

/**
 * IP-based OTP rate limiter for Phase 2+ OTP request/verify endpoints.
 */
function createOtpIpRateLimiter(env) {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.OTP_IP_RATE_LIMIT_MAX,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `otp:ip:${ipKeyGenerator(req.ip || '127.0.0.1')}`,
    handler: rateLimitHandler('RATE_LIMITED', 'Too many OTP attempts from this IP, please try again later')
  });
}

/**
 * Phone-based OTP rate limiter for Phase 2+ OTP request/verify endpoints.
 */
function createOtpPhoneRateLimiter(env) {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.OTP_PHONE_RATE_LIMIT_MAX,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => {
      const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
      const normalized = rawPhone.replace(/\s+/g, '');
      if (normalized) {
        return `otp:phone:${normalized}`;
      }
      return `otp:fallback-ip:${ipKeyGenerator(req.ip || '127.0.0.1')}`;
    },
    handler: rateLimitHandler('OTP_COOLDOWN', 'Too many OTP requests for this phone number, please try again later')
  });
}

module.exports = {
  createGlobalRateLimiter,
  createOtpIpRateLimiter,
  createOtpPhoneRateLimiter,
  rateLimitHandler
};
