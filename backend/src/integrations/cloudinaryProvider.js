const cloudinary = require('cloudinary').v2;
const { ApiError } = require('../utils/ApiError');

function ensureConfigured(env) {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw new ApiError(503, 'Cloudinary credentials are not configured on the server', {
      code: 'CLOUDINARY_NOT_CONFIGURED'
    });
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true
  });
}

function generateUploadSignature({ folder, publicId, env }) {
  ensureConfigured(env);
  const timestamp = Math.floor(Date.now() / 1000);
  const paramsToSign = {
    folder,
    public_id: publicId,
    timestamp,
    allowed_formats: 'jpg,jpeg,png,webp'
  };
  const signature = cloudinary.utils.api_sign_request(
    paramsToSign,
    env.CLOUDINARY_API_SECRET
  );
  return {
    signature,
    timestamp,
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    folder,
    publicId,
    allowedFormats: 'jpg,jpeg,png,webp'
  };
}

/**
 * Fetches actual uploaded resource metadata from Cloudinary API.
 * Never trusts client-declared MIME type alone.
 */
async function fetchAssetMetadata(publicId, env) {
  ensureConfigured(env);
  const resource = await cloudinary.api.resource(publicId, { resource_type: 'image' });
  return {
    publicId: resource.public_id,
    format: String(resource.format || '').toLowerCase(),
    bytes: Number(resource.bytes || 0),
    secureUrl: resource.secure_url,
    resourceType: resource.resource_type
  };
}

async function destroyAsset(publicId, env) {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    return { result: 'skipped' };
  }
  ensureConfigured(env);
  return cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
}

module.exports = {
  generateUploadSignature,
  fetchAssetMetadata,
  destroyAsset
};
