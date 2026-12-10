const express = require('express');
const { z } = require('zod');
const { createNotificationController } = require('../controllers/notification.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

function createNotificationRouter(env) {
  const router = express.Router();
  const controller = createNotificationController();
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('customer', 'delivery_partner'));

  router.get('/', controller.list);
  router.patch(
    '/:id/read',
    validate({ params: z.object({ id: z.string().regex(objectIdRegex, 'Invalid notification id') }) }),
    controller.markRead
  );
  router.patch('/read-all', controller.markAllRead);

  return router;
}

module.exports = { createNotificationRouter };
