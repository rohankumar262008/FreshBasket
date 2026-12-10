const express = require('express');
const { z } = require('zod');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const { sendSuccess } = require('../utils/ApiResponse');
const mediaService = require('../services/media.service');

const signatureSchema = {
  body: z.object({
    folder: z.enum(['products', 'categories']).default('products'),
    mimeType: z.string().trim().min(3).max(60),
    fileSizeBytes: z.number().int().min(1)
  })
};

const verifySchema = {
  body: z.object({
    publicId: z.string().trim().min(3).max(200),
    resourceType: z.enum(['Product', 'Category']).optional(),
    resourceId: z.string().trim().max(64).optional()
  })
};

const deleteSchema = {
  body: z.object({
    publicId: z.string().trim().min(3).max(200)
  })
};

function createMediaRouter(env) {
  const router = express.Router();
  const authenticate = createAuthenticateMiddleware(env);

  router.use(authenticate, authorize('admin'));

  router.post('/signature', validate(signatureSchema), async (req, res) => {
    const data = await mediaService.createUploadSignature({
      ...req.body,
      adminId: req.user.id,
      env
    });
    return sendSuccess(res, {
      statusCode: 201,
      message: 'Cloudinary upload signature generated',
      data
    });
  });

  router.post('/verify', validate(verifySchema), async (req, res) => {
    const data = await mediaService.verifyAndAttachAsset({
      ...req.body,
      adminId: req.user.id,
      env,
      req
    });
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Media asset verified with Cloudinary',
      data
    });
  });

  router.delete('/', validate(deleteSchema), async (req, res) => {
    const data = await mediaService.deleteAsset({
      publicId: req.body.publicId,
      adminId: req.user.id,
      env,
      req
    });
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Media asset deleted',
      data
    });
  });

  return router;
}

module.exports = { createMediaRouter };
