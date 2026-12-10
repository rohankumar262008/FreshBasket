const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { RefreshToken } = require('../models/RefreshToken');
const { User } = require('../models/User');
const { DeliveryPartner } = require('../models/DeliveryPartner');
const { Admin } = require('../models/Admin');
const { runInTransaction } = require('../config/database');
const { generateOpaqueToken, hashToken } = require('../utils/crypto');
const { ApiError } = require('../utils/ApiError');

const JWT_ISSUER = 'freshbasket-api';

function signAccessToken({ subjectId, role, adminLevel = null }, env) {
  const payload = {
    role,
    tokenType: 'access',
    ...(adminLevel ? { adminLevel } : {})
  };

  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    subject: subjectId.toString(),
    issuer: JWT_ISSUER,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN
  });
}

function verifyAccessToken(token, env) {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      issuer: JWT_ISSUER
    });

    if (!decoded || decoded.tokenType !== 'access' || !decoded.sub || !decoded.role) {
      throw ApiError.unauthorized('Invalid access token claims', 'INVALID_TOKEN');
    }

    return decoded;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err && err.name === 'TokenExpiredError') {
      throw ApiError.unauthorized('Access token has expired', 'TOKEN_EXPIRED');
    }
    throw ApiError.unauthorized('Invalid access token', 'INVALID_TOKEN');
  }
}

async function createRefreshTokenRecord(
  { subjectId, subjectRole, familyId = crypto.randomUUID(), userAgent = '', ipAddress = '', session = null },
  env
) {
  const rawRefreshToken = generateOpaqueToken(48);
  const tokenHash = hashToken(rawRefreshToken, env.JWT_REFRESH_SECRET);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

  await RefreshToken.create(
    [
      {
        tokenHash,
        familyId,
        subjectId,
        subjectRole,
        expiresAt,
        userAgent: String(userAgent || '').slice(0, 256),
        ipAddress: String(ipAddress || '').slice(0, 64)
      }
    ],
    session ? { session } : {}
  );

  return {
    rawRefreshToken,
    tokenHash,
    familyId,
    expiresAt
  };
}

async function loadActiveSubject(subjectId, subjectRole, session = null) {
  const opts = session ? { session } : {};
  let doc = null;

  if (subjectRole === 'customer') {
    doc = await User.findById(subjectId, null, opts);
  } else if (subjectRole === 'delivery_partner') {
    doc = await DeliveryPartner.findById(subjectId, null, opts);
  } else if (subjectRole === 'admin') {
    doc = await Admin.findById(subjectId, null, opts);
  }

  if (!doc || !doc.isActive) {
    throw ApiError.unauthorized('Account is inactive or no longer exists', 'ACCOUNT_INACTIVE');
  }

  return doc;
}

/**
 * Rotates a refresh token atomically inside a MongoDB Replica-Set transaction.
 * Revokes the entire token family if a previously rotated/revoked token is reused.
 */
async function rotateRefreshToken({ rawRefreshToken, allowedRoles, userAgent = '', ipAddress = '' }, env) {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
    throw ApiError.unauthorized('Refresh token is required', 'INVALID_REFRESH_TOKEN');
  }

  const presentedHash = hashToken(rawRefreshToken, env.JWT_REFRESH_SECRET);
  const existing = await RefreshToken.findOne({ tokenHash: presentedHash });

  if (!existing) {
    throw ApiError.unauthorized('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  if (Array.isArray(allowedRoles) && !allowedRoles.includes(existing.subjectRole)) {
    throw ApiError.forbidden('Refresh token cannot be used on this endpoint', 'FORBIDDEN');
  }

  if (existing.revokedAt !== null) {
    await RefreshToken.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    throw ApiError.unauthorized('Refresh token reuse detected; session family revoked', 'TOKEN_REUSE_DETECTED');
  }

  if (existing.expiresAt <= new Date()) {
    throw ApiError.unauthorized('Refresh token has expired', 'REFRESH_TOKEN_EXPIRED');
  }

  const nextRawToken = generateOpaqueToken(48);
  const nextHash = hashToken(nextRawToken, env.JWT_REFRESH_SECRET);
  const nextExpiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

  let actor;
  await runInTransaction(async (session) => {
    const claimed = await RefreshToken.findOneAndUpdate(
      { _id: existing._id, revokedAt: null },
      { $set: { revokedAt: new Date(), replacedByHash: nextHash } },
      { session, returnDocument: 'after' }
    );

    if (!claimed) {
      await RefreshToken.updateMany(
        { familyId: existing.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
        { session }
      );
      throw ApiError.unauthorized('Refresh token reuse detected; session family revoked', 'TOKEN_REUSE_DETECTED');
    }

    actor = await loadActiveSubject(existing.subjectId, existing.subjectRole, session);

    await RefreshToken.create(
      [
        {
          tokenHash: nextHash,
          familyId: existing.familyId,
          subjectId: existing.subjectId,
          subjectRole: existing.subjectRole,
          expiresAt: nextExpiresAt,
          userAgent: String(userAgent || '').slice(0, 256),
          ipAddress: String(ipAddress || '').slice(0, 64)
        }
      ],
      { session }
    );
  });

  const accessToken = signAccessToken(
    {
      subjectId: actor._id,
      role: existing.subjectRole,
      adminLevel: existing.subjectRole === 'admin' ? actor.role : null
    },
    env
  );

  return {
    accessToken,
    rawRefreshToken: nextRawToken,
    role: existing.subjectRole,
    actor
  };
}

async function revokeTokens({ rawRefreshToken, subjectId, subjectRole, allSessions = false }, env) {
  const now = new Date();

  if (allSessions) {
    await RefreshToken.updateMany(
      { subjectId, subjectRole, revokedAt: null },
      { $set: { revokedAt: now } }
    );
    return;
  }

  if (!rawRefreshToken) {
    throw ApiError.badRequest('refreshToken is required unless allSessions is true', [], 'VALIDATION_ERROR');
  }

  const tokenHash = hashToken(rawRefreshToken, env.JWT_REFRESH_SECRET);
  await RefreshToken.updateOne(
    { tokenHash, subjectId, subjectRole, revokedAt: null },
    { $set: { revokedAt: now } }
  );
}

module.exports = {
  signAccessToken,
  verifyAccessToken,
  createRefreshTokenRecord,
  rotateRefreshToken,
  revokeTokens,
  loadActiveSubject
};
