const { verifyAccessToken, loadActiveSubject } = require('../services/token.service');
const { timingSafeEqualString } = require('../utils/crypto');
const { ApiError } = require('../utils/ApiError');

/**
 * Verifies Bearer JWT access token and ensures the account is still active in MongoDB.
 */
function createAuthenticateMiddleware(env) {
  return async function authenticate(req, _res, next) {
    const authHeader = req.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(ApiError.unauthorized('Missing or invalid Authorization header', 'UNAUTHORIZED'));
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return next(ApiError.unauthorized('Access token is empty', 'UNAUTHORIZED'));
    }

    try {
      const decoded = verifyAccessToken(token, env);
      const actor = await loadActiveSubject(decoded.sub, decoded.role);

      req.user = {
        id: actor._id.toString(),
        role: decoded.role,
        adminLevel: decoded.adminLevel || null,
        actor
      };

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Enforces RBAC role membership on authenticated routes.
 */
function authorize(...allowedRoles) {
  return function authorizeMiddleware(req, _res, next) {
    if (!req.user) {
      return next(ApiError.unauthorized('Authentication required', 'UNAUTHORIZED'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(ApiError.forbidden('You do not have permission to perform this action', 'FORBIDDEN'));
    }

    return next();
  };
}

/**
 * Verifies double-submit CSRF cookie/header pair and Origin header for admin browser sessions.
 */
function createAdminCsrfMiddleware(env) {
  return function verifyAdminCsrf(req, _res, next) {
    const origin = req.get('origin');
    if (origin && !env.CORS_ORIGINS.includes(origin)) {
      return next(ApiError.forbidden('Request origin is not allowed', 'CSRF_INVALID'));
    }

    const cookieCsrf = req.cookies?.['XSRF-TOKEN'];
    const headerCsrf = req.get('x-csrf-token');

    if (!cookieCsrf || !headerCsrf || !timingSafeEqualString(cookieCsrf, headerCsrf)) {
      return next(ApiError.forbidden('Missing or invalid CSRF token', 'CSRF_INVALID'));
    }

    return next();
  };
}

/**
 * Optional authentication: populates req.user only if a valid Bearer JWT + active DB subject exist.
 * Never trusts client-supplied role claims without cryptographic JWT + DB verification.
 */
function createOptionalAuthenticateMiddleware(env) {
  return async function optionalAuthenticate(req, _res, next) {
    const authHeader = req.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next();
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      return next();
    }
    try {
      const decoded = verifyAccessToken(token, env);
      const actor = await loadActiveSubject(decoded.sub, decoded.role);
      req.user = {
        id: actor._id.toString(),
        role: decoded.role,
        adminLevel: decoded.adminLevel || null,
        actor
      };
    } catch {
      // Ignore invalid/expired token on optional public browse endpoints
    }
    return next();
  };
}

module.exports = {
  createAuthenticateMiddleware,
  createOptionalAuthenticateMiddleware,
  authorize,
  createAdminCsrfMiddleware
};
