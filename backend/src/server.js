const http = require('http');
const { loadEnv } = require('./config/env');
const { logger } = require('./config/logger');
const { connectDatabase, disconnectDatabase } = require('./config/database');
const { createApp } = require('./app');
const { startReservationSweeper } = require('./jobs/reservationSweeper');
const { processOutboxBatch } = require('./jobs/fcmOutboxWorker');
const { cleanupAbandonedUploads } = require('./services/media.service');

async function bootstrap() {
  const env = loadEnv();

  await connectDatabase(env.MONGODB_URI, {
    requireReplicaSet: env.REQUIRE_REPLICA_SET
  });

  const app = createApp(env);
  const server = http.createServer(app);
  const sweeperTimer = startReservationSweeper({ intervalMs: 60000 });
  const outboxTimer = setInterval(() => {
    processOutboxBatch({ env, limit: 25 }).catch((err) => {
      logger.error('FCM outbox worker error', { error: err });
    });
  }, 5000);
  const mediaCleanupTimer = setInterval(() => {
    cleanupAbandonedUploads({ env }).catch((err) => {
      logger.error('Abandoned media cleanup error', { error: err });
    });
  }, 15 * 60 * 1000);

  server.listen(env.PORT, () => {
    logger.info('FreshBasket backend server started', {
      port: env.PORT,
      environment: env.NODE_ENV,
      apiPrefix: env.API_PREFIX
    });
  });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(sweeperTimer);
    clearInterval(outboxTimer);
    clearInterval(mediaCleanupTimer);
    logger.info(`Received ${signal}, shutting down gracefully`);

    server.close(async (closeErr) => {
      if (closeErr) {
        logger.error('Error closing HTTP server', { error: closeErr });
      }
      try {
        await disconnectDatabase();
        logger.info('Database connection closed');
        process.exit(closeErr ? 1 : 0);
      } catch (dbErr) {
        logger.error('Error disconnecting database', { error: dbErr });
        process.exit(1);
      }
    });

    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled Promise Rejection', { error: reason });
    shutdown('unhandledRejection');
  });
}

if (require.main === module) {
  bootstrap().catch((err) => {
    logger.error('Failed to bootstrap backend server', { error: err });
    process.exit(1);
  });
}

module.exports = { bootstrap };
