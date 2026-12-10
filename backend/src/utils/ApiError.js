class ApiError extends Error {
  constructor(statusCode, message, { code = 'INTERNAL_ERROR', details = [], isOperational = true } = {}) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message = 'Bad request', details = [], code = 'BAD_REQUEST') {
    return new ApiError(400, message, { code, details });
  }

  static validation(message = 'Validation failed', details = []) {
    return new ApiError(400, message, { code: 'VALIDATION_ERROR', details });
  }

  static unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED') {
    return new ApiError(401, message, { code });
  }

  static forbidden(message = 'Access denied', code = 'FORBIDDEN') {
    return new ApiError(403, message, { code });
  }

  static notFound(message = 'Resource not found', code = 'NOT_FOUND') {
    return new ApiError(404, message, { code });
  }

  static conflict(message = 'Resource conflict', code = 'CONFLICT') {
    return new ApiError(409, message, { code });
  }

  static tooManyRequests(message = 'Too many requests', code = 'RATE_LIMITED') {
    return new ApiError(429, message, { code });
  }

  static internal(message = 'Internal server error', code = 'INTERNAL_ERROR') {
    return new ApiError(500, message, { code, isOperational: false });
  }
}

module.exports = { ApiError };
