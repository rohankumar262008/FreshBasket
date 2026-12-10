const { ApiError } = require('../utils/ApiError');
const { logger } = require('../config/logger');

function notFoundHandler(req, _res, next) {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`, 'ROUTE_NOT_FOUND'));
}

function normalizeError(err) {
  if (err instanceof ApiError) {
    return err;
  }

  // Malformed JSON request body
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return ApiError.badRequest('Malformed JSON payload', [], 'INVALID_JSON');
  }

  // Mongoose invalid ObjectId
  if (err && err.name === 'CastError') {
    return ApiError.badRequest(`Invalid value for field '${err.path}'`, [], 'INVALID_IDENTIFIER');
  }

  // Mongoose schema validation error
  if (err && err.name === 'ValidationError' && err.errors) {
    const details = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message
    }));
    return ApiError.validation('Database validation failed', details);
  }

  // MongoDB duplicate key error
  if (err && err.code === 11000) {
    const fields = Object.keys(err.keyPattern || {});
    return ApiError.conflict(
      fields.length ? `Duplicate value for ${fields.join(', ')}` : 'Duplicate resource conflict',
      'CONFLICT'
    );
  }

  return ApiError.internal('An unexpected internal error occurred');
}

function createErrorHandler(env) {
  return (err, req, res, _next) => {
    const normalized = normalizeError(err);

    if (normalized.statusCode >= 500) {
      logger.error('Unhandled request error', {
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl,
        error: err
      });
    }

    const payload = {
      success: false,
      message: normalized.message,
      error: {
        code: normalized.code,
        details: normalized.details || []
      }
    };

    if (env.NODE_ENV === 'development' && err && err.stack && normalized.statusCode >= 500) {
      payload.error.debug = err.message;
    }

    return res.status(normalized.statusCode).json(payload);
  };
}

module.exports = {
  notFoundHandler,
  createErrorHandler,
  normalizeError
};
