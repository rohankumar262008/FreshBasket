const express = require('express');
const { createUserController } = require('../controllers/user.controller');
const { createAuthenticateMiddleware, authorize } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const {
  updateProfileSchema,
  avatarSignatureSchema,
  avatarVerifySchema,
  registerFcmTokenSchema,
  createAddressSchema,
  updateAddressSchema,
  deleteAddressSchema
} = require('../validators/user.validator');

function createUserRouter(env) {
  const router = express.Router();
  const controller = createUserController(env);
  const authenticate = createAuthenticateMiddleware(env);

  // All /users routes require an authenticated customer
  router.use(authenticate, authorize('customer'));

  router.get('/profile', controller.getProfile);
  router.patch('/profile', validate(updateProfileSchema), controller.updateProfile);
  router.post(
    '/profile/avatar/signature',
    validate(avatarSignatureSchema),
    controller.createAvatarSignature
  );
  router.post('/profile/avatar/verify', validate(avatarVerifySchema), controller.verifyAvatarUpload);
  router.delete('/profile/avatar', controller.removeAvatar);
  router.post('/fcm-token', validate(registerFcmTokenSchema), controller.registerFcmToken);
  router.delete('/fcm-token', validate(registerFcmTokenSchema), controller.unregisterFcmToken);

  router.get('/addresses', controller.listAddresses);
  router.post('/addresses', validate(createAddressSchema), controller.createAddress);
  router.patch('/addresses/:addressId', validate(updateAddressSchema), controller.updateAddress);
  router.delete('/addresses/:addressId', validate(deleteAddressSchema), controller.deleteAddress);

  return router;
}

module.exports = { createUserRouter };
