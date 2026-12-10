const SENSITIVE_KEY_PATTERN =
  /^(authorization|cookie|set-cookie|password|passwordhash|otp|otphash|otp_hash_secret|jwt_access_secret|jwt_refresh_secret|accesstoken|refreshtoken|token|secret|razorpay_signature|x-csrf-token|x-razorpay-signature)$/i;

/**
 * Deeply redacts sensitive keys before writing structured log lines.
 */
function redactSensitive(value, depth = 0) {
  if (value === null || value === undefined || depth > 5) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, depth + 1));
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      ...(process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'staging'
        ? { stack: value.stack }
        : {})
    };
  }
  if (typeof value === 'object') {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        clean[key] = '[REDACTED]';
      } else {
        clean[key] = redactSensitive(val, depth + 1);
      }
    }
    return clean;
  }
  return value;
}

function formatLog(level, message, meta) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(meta !== undefined ? { meta: redactSensitive(meta) } : {})
  };
  return JSON.stringify(entry);
}

const logger = {
  info(message, meta) {
    if (process.env.NODE_ENV === 'test') return;
    console.info(formatLog('info', message, meta));
  },
  warn(message, meta) {
    if (process.env.NODE_ENV === 'test') return;
    console.warn(formatLog('warn', message, meta));
  },
  error(message, meta) {
    if (process.env.NODE_ENV === 'test') return;
    console.error(formatLog('error', message, meta));
  },
  debug(message, meta) {
    if (
      process.env.NODE_ENV === 'production' ||
      process.env.NODE_ENV === 'staging' ||
      process.env.NODE_ENV === 'test'
    ) {
      return;
    }
    console.debug(formatLog('debug', message, meta));
  }
};

module.exports = {
  logger,
  redactSensitive
};
