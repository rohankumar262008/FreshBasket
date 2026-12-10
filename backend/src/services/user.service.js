const { User } = require('../models/User');
const { Address } = require('../models/Address');
const { runInTransaction } = require('../config/database');
const { normalizePhone } = require('../utils/crypto');
const { ApiError } = require('../utils/ApiError');

async function getProfile(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw ApiError.notFound('Customer not found', 'USER_NOT_FOUND');
  }
  return user.toSafeJSON();
}

async function updateProfile(userId, updates) {
  const user = await User.findById(userId);
  if (!user) {
    throw ApiError.notFound('Customer not found', 'USER_NOT_FOUND');
  }

  if (updates.name !== undefined) user.name = updates.name;
  if (updates.email !== undefined) user.email = updates.email;
  if (updates.avatarUrl !== undefined) user.avatarUrl = updates.avatarUrl;

  await user.save();
  return user.toSafeJSON();
}

async function registerFcmToken(userId, token) {
  const user = await User.findByIdAndUpdate(
    userId,
    { $addToSet: { fcmTokens: token } },
    { returnDocument: 'after' }
  );
  if (!user) {
    throw ApiError.notFound('Customer not found', 'USER_NOT_FOUND');
  }
  if (user.fcmTokens.length > 5) {
    await User.updateOne({ _id: userId }, { $set: { fcmTokens: user.fcmTokens.slice(-5) } });
  }
  return { registered: true };
}

async function unregisterFcmToken(userId, token) {
  const user = await User.findByIdAndUpdate(
    userId,
    { $pull: { fcmTokens: token } },
    { returnDocument: 'after' }
  );
  if (!user) {
    throw ApiError.notFound('Customer not found', 'USER_NOT_FOUND');
  }
  return { unregistered: true };
}

async function listAddresses(userId) {
  const addresses = await Address.find({ userId }).sort({ isDefault: -1, updatedAt: -1 });
  return addresses.map((addr) => addr.toSafeJSON());
}

async function createAddress(userId, payload) {
  const normalizedPhone = normalizePhone(payload.phone);

  let created;
  await runInTransaction(async (session) => {
    const existingCount = await Address.countDocuments({ userId }).session(session);
    const shouldBeDefault = Boolean(payload.isDefault) || existingCount === 0;

    if (shouldBeDefault) {
      await Address.updateMany({ userId, isDefault: true }, { $set: { isDefault: false } }, { session });
    }

    const [doc] = await Address.create(
      [
        {
          userId,
          label: payload.label,
          recipientName: payload.recipientName,
          phone: normalizedPhone,
          line1: payload.line1,
          line2: payload.line2 || '',
          landmark: payload.landmark || '',
          city: payload.city,
          state: payload.state,
          postalCode: payload.postalCode,
          ...(payload.location ? { location: payload.location } : {}),
          isDefault: shouldBeDefault
        }
      ],
      { session }
    );

    if (shouldBeDefault) {
      await User.updateOne({ _id: userId }, { $set: { defaultAddressId: doc._id } }, { session });
    }

    created = doc;
  });

  return created.toSafeJSON();
}

async function updateAddress(userId, addressId, updates) {
  const cleanUpdates = { ...updates };
  if (cleanUpdates.phone !== undefined) {
    cleanUpdates.phone = normalizePhone(cleanUpdates.phone);
  }

  let updated;
  await runInTransaction(async (session) => {
    const address = await Address.findOne({ _id: addressId, userId }, null, { session });
    if (!address) {
      throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
    }

    if (cleanUpdates.isDefault === true) {
      await Address.updateMany(
        { userId, _id: { $ne: address._id }, isDefault: true },
        { $set: { isDefault: false } },
        { session }
      );
      await User.updateOne({ _id: userId }, { $set: { defaultAddressId: address._id } }, { session });
    }

    if (cleanUpdates.location === null) {
      address.location = undefined;
      delete cleanUpdates.location;
    }

    Object.assign(address, cleanUpdates);
    await address.save({ session });
    updated = address;
  });

  return updated.toSafeJSON();
}

async function deleteAddress(userId, addressId) {
  await runInTransaction(async (session) => {
    const deleted = await Address.findOneAndDelete({ _id: addressId, userId }, { session });
    if (!deleted) {
      throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
    }

    if (deleted.isDefault) {
      const replacement = await Address.findOne({ userId }, null, { session }).sort({ updatedAt: -1 });
      if (replacement) {
        replacement.isDefault = true;
        await replacement.save({ session });
        await User.updateOne({ _id: userId }, { $set: { defaultAddressId: replacement._id } }, { session });
      } else {
        await User.updateOne({ _id: userId }, { $set: { defaultAddressId: null } }, { session });
      }
    }
  });
}

module.exports = {
  getProfile,
  updateProfile,
  registerFcmToken,
  unregisterFcmToken,
  listAddresses,
  createAddress,
  updateAddress,
  deleteAddress
};
