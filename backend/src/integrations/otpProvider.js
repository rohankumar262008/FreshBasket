const { ApiError } = require('../utils/ApiError');

/**
 * Sends an OTP via the configured delivery mechanism.
 * Uses console output in development and controlled staging when OTP_MODE=console.
 * NOTE: In staging with OTP_MODE=console, OTP codes and phone numbers are written to server logs.
 * Never logs OTP values in production or exposes OTP_HASH_SECRET anywhere.
 */
async function sendOtp({ phone, otp, expiresInSeconds }, env) {
  if (env.OTP_MODE === 'console') {
    if (env.NODE_ENV === 'production') {
      throw ApiError.internal('Console OTP delivery is not allowed in production');
    }
    if (env.NODE_ENV === 'development' || env.NODE_ENV === 'staging') {
      console.info(`[DEV OTP] phone=${phone} code=${otp} expiresIn=${expiresInSeconds}s`);
    }
    return { delivered: true, channel: 'console' };
  }

  throw ApiError.internal('External SMS OTP provider is not configured', 'OTP_PROVIDER_UNCONFIGURED');
}

module.exports = {
  sendOtp
};
