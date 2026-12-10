const { getDatabaseHealth } = require('../config/database');
const { sendSuccess } = require('../utils/ApiResponse');

function createHealthController(env) {
  return async function getHealth(_req, res) {
    const db = await getDatabaseHealth();
    const replicaReady = !env.REQUIRE_REPLICA_SET || db.transactionsSupported;
    const isHealthy = db.connected && replicaReady;

    const data = {
      status: isHealthy ? 'healthy' : 'unhealthy',
      service: 'freshbasket-backend',
      environment: env.NODE_ENV,
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      timestamp: new Date().toISOString(),
      database: db
    };

    if (!isHealthy) {
      return res.status(503).json({
        success: false,
        message: 'Service unhealthy: database or replica-set transactions unavailable',
        data,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          details: []
        }
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Service is healthy',
      data
    });
  };
}

module.exports = { createHealthController };
