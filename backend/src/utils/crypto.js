const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { ApiError } = require('../utils/ApiError');

/**
 * Normalizes phone numbers to canonical E.164 format.
 * 10-digit Indian mobile numbers (6-9xxxxxxxxx) normalize to +91xxxxxxxxxx.
 */
function normalizePhone(rawPhone) {
  if (typeof rawPhone !== 'string') {
    throw ApiError.validation('Invalid phone number', [{ field: 'phone', message: 'Phone must be a string' }]);
  }

  const stripped = rawPhone.replace(/[\s\-()]/g, '');
  const normalized = /^[6-9]\d{9}$/.test(stripped) ? `+91${stripped}` : stripped;

  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw ApiError.validation('Invalid phone number format', [
      { field: 'phone', message: 'Provide a valid 10-digit mobile number or E.164 phone number' }
    ]);
  }

  return normalized;
}

function generateNumericOtp(digits = 6) {
  const max = 10 ** digits;
  return crypto.randomInt(0, max).toString().padStart(digits, '0');
}

function hashOtp({ phone, purpose, otp, secret }) {
  return crypto.createHmac('sha256', secret).update(`${purpose}:${phone}:${otp}`).digest('hex');
}

function timingSafeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function generateOpaqueToken(byteLength = 48) {
  return crypto.randomBytes(byteLength).toString('base64url');
}

function hashToken(rawToken, secret) {
  return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
}

async function hashPassword(plainPassword, cost = 12) {
  return bcrypt.hash(plainPassword, cost);
}

async function verifyPassword(plainPassword, passwordHash) {
  if (!plainPassword || !passwordHash) {
    return false;
  }
  return bcrypt.compare(plainPassword, passwordHash);
}

/**
 * Derives independent 32-byte HMAC and AES-256-GCM encryption keys via HKDF-SHA256.
 */
function deriveDeliveryOtpKeys(masterSecret) {
  const salt = Buffer.from('freshbasket-delivery-otp-v1', 'utf8');
  const hmacKey = Buffer.from(
    crypto.hkdfSync('sha256', masterSecret, salt, Buffer.from('delivery-otp-hmac-key', 'utf8'), 32)
  );
  const encKey = Buffer.from(
    crypto.hkdfSync('sha256', masterSecret, salt, Buffer.from('delivery-otp-aes-gcm-key', 'utf8'), 32)
  );
  return { hmacKey, encKey };
}

function hashDeliveryOtp({ orderId, otp, masterSecret }) {
  const { hmacKey } = deriveDeliveryOtpKeys(masterSecret);
  return crypto.createHmac('sha256', hmacKey).update(`${orderId}:${otp}`).digest('hex');
}

function encryptDeliveryOtp({ otp, masterSecret }) {
  const { encKey } = deriveDeliveryOtpKeys(masterSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  const encrypted = Buffer.concat([cipher.update(String(otp), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptDeliveryOtp({ ciphertext, masterSecret }) {
  if (!ciphertext || typeof ciphertext !== 'string') return null;
  const parts = ciphertext.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, encHex] = parts;
  const { encKey } = deriveDeliveryOtpKeys(masterSecret);
  const decipher = crypto.createDecipheriv('aes-256-gcm', encKey, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

module.exports = {
  normalizePhone,
  generateNumericOtp,
  hashOtp,
  timingSafeEqualString,
  generateOpaqueToken,
  hashToken,
  hashPassword,
  verifyPassword,
  deriveDeliveryOtpKeys,
  hashDeliveryOtp,
  encryptDeliveryOtp,
  decryptDeliveryOtp
};
