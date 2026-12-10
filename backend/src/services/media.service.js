const crypto = require('crypto');
const { MediaAsset } = require('../models/MediaAsset');
const cloudinaryProvider = require('../integrations/cloudinaryProvider');
const { recordAuditLog } = require('./audit.service');
const { ApiError } = require('../utils/ApiError');

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_FORMATS = ['jpg', 'jpeg', 'png', 'webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

async function createUploadSignature({ folder, mimeType, fileSizeBytes, adminId, env }) {
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw ApiError.badRequest(
      'Only JPEG, PNG, and WebP images are allowed',
      [],
      'INVALID_IMAGE_MIME'
    );
  }
  if (!Number.isInteger(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > MAX_IMAGE_BYTES) {
    throw ApiError.badRequest(
      'Image file size must be between 1 byte and 5 MB',
      [],
      'INVALID_IMAGE_SIZE'
    );
  }

  const targetFolder = folder === 'categories' ? 'freshbasket/categories' : 'freshbasket/products';
  const uniqueId = crypto.randomUUID();
  const publicId = `${targetFolder}/${uniqueId}`;

  const signed = cloudinaryProvider.generateUploadSignature({
    folder: targetFolder,
    publicId: uniqueId,
    env
  });

  await MediaAsset.create({
    publicId,
    folder: targetFolder,
    declaredMimeType: mimeType,
    status: 'SIGNED',
    uploadedByAdminId: adminId,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000)
  });

  return {
    ...signed,
    publicId,
    assetLeafId: uniqueId,
    maxBytes: MAX_IMAGE_BYTES
  };
}

/**
 * Verifies actual uploaded file metadata directly with Cloudinary before attaching.
 */
async function verifyAndAttachAsset({
  publicId,
  resourceType = null,
  resourceId = null,
  adminId,
  env,
  req = null
}) {
  const asset = await MediaAsset.findOne({ publicId });
  if (!asset) {
    throw ApiError.notFound('Signed media asset not found', 'MEDIA_ASSET_NOT_FOUND');
  }
  if (asset.status === 'DELETED') {
    throw ApiError.conflict('Media asset has already been deleted', 'MEDIA_ASSET_DELETED');
  }

  // External Cloudinary API call runs outside any MongoDB transaction
  const meta = await cloudinaryProvider.fetchAssetMetadata(publicId, env);
  if (!ALLOWED_FORMATS.includes(meta.format)) {
    await cloudinaryProvider.destroyAsset(publicId, env).catch(() => {});
    asset.status = 'DELETED';
    await asset.save();
    throw ApiError.badRequest(
      `Verified image format (${meta.format}) is not allowed`,
      [],
      'UNSUPPORTED_CLOUDINARY_FORMAT'
    );
  }
  if (meta.bytes <= 0 || meta.bytes > MAX_IMAGE_BYTES) {
    await cloudinaryProvider.destroyAsset(publicId, env).catch(() => {});
    asset.status = 'DELETED';
    await asset.save();
    throw ApiError.badRequest(
      'Uploaded image exceeds maximum 5 MB limit',
      [],
      'IMAGE_TOO_LARGE'
    );
  }

  asset.verifiedFormat = meta.format;
  asset.verifiedBytes = meta.bytes;
  asset.url = meta.secureUrl;
  asset.status = 'ATTACHED';
  asset.resourceType = resourceType;
  asset.resourceId = resourceId;
  await asset.save();

  await recordAuditLog({
    actorRole: 'admin',
    actorId: adminId,
    action: 'MEDIA_ASSET_VERIFIED',
    resourceType: 'MediaAsset',
    resourceId: asset.publicId,
    afterState: {
      url: asset.url,
      format: asset.verifiedFormat,
      bytes: asset.verifiedBytes
    },
    req
  });

  return {
    publicId: asset.publicId,
    url: asset.url,
    format: asset.verifiedFormat,
    bytes: asset.verifiedBytes
  };
}

async function deleteAsset({ publicId, adminId, env, req = null }) {
  const asset = await MediaAsset.findOne({ publicId });
  if (!asset) {
    throw ApiError.notFound(
      'Media asset not found in registry; arbitrary deletion blocked',
      'MEDIA_ASSET_NOT_FOUND'
    );
  }
  if (asset.status === 'DELETED') {
    return { deleted: true, publicId };
  }

  await cloudinaryProvider.destroyAsset(publicId, env);
  asset.status = 'DELETED';
  await asset.save();

  await recordAuditLog({
    actorRole: 'admin',
    actorId: adminId,
    action: 'MEDIA_ASSET_DELETED',
    resourceType: 'MediaAsset',
    resourceId: publicId,
    req
  });

  return { deleted: true, publicId };
}

async function cleanupAbandonedUploads({ env } = {}) {
  const now = new Date();
  const expired = await MediaAsset.find({
    status: 'SIGNED',
    expiresAt: { $lte: now }
  }).limit(50);

  let cleaned = 0;
  for (const asset of expired) {
    await cloudinaryProvider.destroyAsset(asset.publicId, env).catch(() => {});
    asset.status = 'DELETED';
    await asset.save();
    cleaned += 1;
  }
  return { cleaned };
}

module.exports = {
  createUploadSignature,
  verifyAndAttachAsset,
  deleteAsset,
  cleanupAbandonedUploads
};
