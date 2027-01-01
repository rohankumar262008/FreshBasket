const userService = require('../services/user.service');
const mediaService = require('../services/media.service');
const { sendSuccess } = require('../utils/ApiResponse');

function createUserController(env) {
  return {
    async getProfile(req, res) {
      const profile = await userService.getProfile(req.user.id);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Customer profile retrieved',
        data: { user: profile }
      });
    },

    async updateProfile(req, res) {
      const profile = await userService.updateProfile(req.user.id, req.body);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Customer profile updated',
        data: { user: profile }
      });
    },

    async createAvatarSignature(req, res) {
      const data = await mediaService.createCustomerAvatarSignature({
        ...req.body,
        userId: req.user.id,
        env
      });
      return sendSuccess(res, {
        statusCode: 201,
        message: 'Profile photo upload signature generated',
        data
      });
    },

    async verifyAvatarUpload(req, res) {
      const data = await mediaService.verifyAndAttachCustomerAvatar({
        publicId: req.body.publicId,
        userId: req.user.id,
        env
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Profile photo updated',
        data
      });
    },

    async removeAvatar(req, res) {
      const data = await mediaService.removeCustomerAvatar({
        userId: req.user.id,
        env
      });
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Profile photo removed',
        data
      });
    },

    async registerFcmToken(req, res) {
      const data = await userService.registerFcmToken(req.user.id, req.body.token);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'FCM token registered',
        data
      });
    },

    async unregisterFcmToken(req, res) {
      const data = await userService.unregisterFcmToken(req.user.id, req.body.token);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'FCM token unregistered',
        data
      });
    },

    async listAddresses(req, res) {
      const addresses = await userService.listAddresses(req.user.id);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Addresses retrieved',
        data: { addresses }
      });
    },

    async createAddress(req, res) {
      const address = await userService.createAddress(req.user.id, req.body);
      return sendSuccess(res, {
        statusCode: 201,
        message: 'Address added',
        data: { address }
      });
    },

    async updateAddress(req, res) {
      const address = await userService.updateAddress(req.user.id, req.params.addressId, req.body);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Address updated',
        data: { address }
      });
    },

    async deleteAddress(req, res) {
      await userService.deleteAddress(req.user.id, req.params.addressId);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Address deleted',
        data: null
      });
    }
  };
}

module.exports = { createUserController };
