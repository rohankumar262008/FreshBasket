const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const { requestIdMiddleware } = require('./middlewares/requestId');
const { requestLoggerMiddleware } = require('./middlewares/requestLogger');
const { createGlobalRateLimiter } = require('./middlewares/rateLimiter');
const { notFoundHandler, createErrorHandler } = require('./middlewares/errorHandler');
const { createHealthRouter } = require('./routes/health.routes');
const { createAuthRouter } = require('./routes/auth.routes');
const { createUserRouter } = require('./routes/user.routes');
const { createCategoryRouter } = require('./routes/category.routes');
const { createProductRouter } = require('./routes/product.routes');
const { createInventoryRouter } = require('./routes/inventory.routes');
const { createCartRouter } = require('./routes/cart.routes');
const { createCouponRouter, createAdminCouponRouter } = require('./routes/coupon.routes');
const { createOrderRouter } = require('./routes/order.routes');
const { createPaymentRouter } = require('./routes/payment.routes');
const { createAdminReconciliationRouter } = require('./routes/reconciliation.routes');
const { createNotificationRouter } = require('./routes/notification.routes');
const { createDeliveryRouter } = require('./routes/delivery.routes');
const { createAdminDispatchRouter } = require('./routes/adminDispatch.routes');
const { createAdminOverviewRouter } = require('./routes/adminOverview.routes');
const { createMediaRouter } = require('./routes/media.routes');
const { createMapsRouter } = require('./routes/maps.routes');
const { ApiError } = require('./utils/ApiError');

/**
 * Builds and configures the Express application without binding a port.
 */
function createApp(env) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY ? 1 : false);

  app.use(requestIdMiddleware);
  app.use(requestLoggerMiddleware);

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }
    })
  );

  // Strict origin allowlist with credentialed requests for admin_web cookie auth
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          // Allow native mobile clients, curl, and server-to-server requests without Origin header
          return callback(null, true);
        }
        if (env.CORS_ORIGINS.includes(origin)) {
          return callback(null, true);
        }
        return callback(ApiError.forbidden(`CORS origin not allowed: ${origin}`, 'CORS_FORBIDDEN'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Request-Id', 'Idempotency-Key']
    })
  );

  // Body parsing with rawBody preserved for webhook HMAC verification
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        if (buf && buf.length > 0) {
          req.rawBody = buf;
        }
      }
    })
  );
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());

  // Global IP rate limiter
  app.use(createGlobalRateLimiter(env));

  // Versioned API routes
  app.use(`${env.API_PREFIX}/health`, createHealthRouter(env));
  app.use(`${env.API_PREFIX}/auth`, createAuthRouter(env));
  app.use(`${env.API_PREFIX}/users`, createUserRouter(env));
  app.use(`${env.API_PREFIX}/categories`, createCategoryRouter(env));
  app.use(`${env.API_PREFIX}/products`, createProductRouter(env));
  app.use(`${env.API_PREFIX}/inventory`, createInventoryRouter(env));
  app.use(`${env.API_PREFIX}/cart`, createCartRouter(env));
  app.use(`${env.API_PREFIX}/coupons`, createCouponRouter(env));
  app.use(`${env.API_PREFIX}/orders`, createOrderRouter(env));
  app.use(`${env.API_PREFIX}/payments`, createPaymentRouter(env));
  app.use(`${env.API_PREFIX}/admin/coupons`, createAdminCouponRouter(env));
  app.use(`${env.API_PREFIX}/admin`, createAdminReconciliationRouter(env));
  app.use(`${env.API_PREFIX}/admin`, createAdminDispatchRouter(env));
  app.use(`${env.API_PREFIX}/admin/uploads`, createMediaRouter(env));
  app.use(`${env.API_PREFIX}/admin`, createAdminOverviewRouter(env));
  app.use(`${env.API_PREFIX}/maps`, createMapsRouter(env));
  app.use(`${env.API_PREFIX}/notifications`, createNotificationRouter(env));
  app.use(`${env.API_PREFIX}/delivery`, createDeliveryRouter(env));

  // 404 & centralized error handling
  app.use(notFoundHandler);
  app.use(createErrorHandler(env));

  return app;
}

module.exports = { createApp };
