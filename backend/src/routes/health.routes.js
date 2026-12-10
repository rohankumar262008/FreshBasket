const express = require('express');
const { createHealthController } = require('../controllers/health.controller');

function createHealthRouter(env) {
  const router = express.Router();
  router.get('/', createHealthController(env));
  return router;
}

module.exports = { createHealthRouter };
