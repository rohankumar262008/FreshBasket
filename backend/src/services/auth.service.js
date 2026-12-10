const { User } = require('../models/User');
const { OtpChallenge } = require('../models/OtpChallenge');
const { DeliveryPartner } = require('../models/DeliveryPartner');
const { Admin } = require('../models/Admin');
const { runInTransaction } = require('../config/database');
const otpProvider = require('../integrations/otpProvider');
const {
  normalizePhone,
  generateNumericOtp,
  hashOtp,
  timingSafeEqualString,
  verifyPassword
} = require('../utils/crypto');
const { signAccessToken, createRefreshTokenRecord, rotateRefreshToken, revokeTokens } = require('./token.service');
const { recordAuditLog } = require('./audit.service');
const { ApiError } = require('../utils/ApiError');

// Dummy bcrypt hash for constant-time rejection when account does not exist
const DUMMY_BCRYPT_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8lK7R8Y7pU0xY4f5P1sW6qN2u9p3mG';

async function requestCustomerOtp({ phone, purpose = 'LOGIN' }, env) {
  const normalizedPhone = normalizePhone(phone);
  const now = new Date();

  const existing = await OtpChallenge.findOne({ phone: normalizedPhone, purpose });
  if (existing) {
    if (existing.lockedUntil && existing.lockedUntil > now) {
      throw ApiError.tooManyRequests(
        'Too many failed OTP attempts. Please try again later.',
        'OTP_LOCKED'
      );
    }
    if (existing.resendAvailableAt > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resendAvailableAt.getTime() - now.getTime()) / 1000));
      const err = ApiError.tooManyRequests(
        `Please wait ${retryAfterSeconds}s before requesting a new OTP`,
        'OTP_COOLDOWN'
      );
      err.details = [{ field: 'retryAfterSeconds', message: String(retryAfterSeconds) }];
      throw err;
    }
  }

  const otp = generateNumericOtp(6);
  const otpHash = hashOtp({
    phone: normalizedPhone,
    purpose,
    otp,
    secret: env.OTP_HASH_SECRET
  });

  const expiresAt = new Date(now.getTime() + env.OTP_TTL_SECONDS * 1000);
  const resendAvailableAt = new Date(now.getTime() + env.OTP_RESEND_COOLDOWN_SECONDS * 1000);

  await OtpChallenge.findOneAndUpdate(
    { phone: normalizedPhone, purpose },
    {
      $set: {
        otpHash,
        expiresAt,
        resendAvailableAt,
        attempts: 0,
        maxAttempts: env.OTP_MAX_ATTEMPTS,
        lockedUntil: null
      }
    },
    { upsert: true, returnDocument: 'after' }
  );

  await otpProvider.sendOtp(
    {
      phone: normalizedPhone,
      otp,
      expiresInSeconds: env.OTP_TTL_SECONDS
    },
    env
  );

  return {
    phone: normalizedPhone,
    expiresInSeconds: env.OTP_TTL_SECONDS,
    resendAfterSeconds: env.OTP_RESEND_COOLDOWN_SECONDS
  };
}

async function verifyCustomerOtp({ phone, otp, name, purpose = 'LOGIN', userAgent = '', ipAddress = '' }, env) {
  const normalizedPhone = normalizePhone(phone);
  const now = new Date();

  const challenge = await OtpChallenge.findOne({ phone: normalizedPhone, purpose });
  if (!challenge || challenge.expiresAt <= now) {
    throw ApiError.unauthorized('OTP is invalid or has expired', 'OTP_INVALID_OR_EXPIRED');
  }

  if (challenge.lockedUntil && challenge.lockedUntil > now) {
    throw ApiError.tooManyRequests(
      'Maximum OTP verification attempts exceeded. Please try again later.',
      'OTP_LOCKED'
    );
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    throw ApiError.tooManyRequests(
      'Maximum OTP verification attempts exceeded. Please request a new OTP later.',
      'OTP_LOCKED'
    );
  }

  const submittedHash = hashOtp({
    phone: normalizedPhone,
    purpose,
    otp: String(otp).trim(),
    secret: env.OTP_HASH_SECRET
  });

  if (!timingSafeEqualString(submittedHash, challenge.otpHash)) {
    const updated = await OtpChallenge.findOneAndUpdate(
      { _id: challenge._id },
      { $inc: { attempts: 1 } },
      { returnDocument: 'after' }
    );

    if (updated && updated.attempts >= updated.maxAttempts) {
      await OtpChallenge.updateOne(
        { _id: challenge._id },
        { $set: { lockedUntil: new Date(Date.now() + 15 * 60 * 1000) } }
      );
      throw ApiError.tooManyRequests(
        'Maximum OTP verification attempts exceeded. Account OTP temporarily locked.',
        'OTP_LOCKED'
      );
    }

    throw ApiError.unauthorized('OTP is invalid or has expired', 'OTP_INVALID_OR_EXPIRED');
  }

  let user;
  let isNewUser = false;
  let refreshRecord;

  await runInTransaction(async (session) => {
    const consumed = await OtpChallenge.findOneAndDelete({ _id: challenge._id }, { session });
    if (!consumed) {
      throw ApiError.unauthorized('OTP is invalid or has expired', 'OTP_INVALID_OR_EXPIRED');
    }

    user = await User.findOne({ phone: normalizedPhone }, null, { session });

    if (!user) {
      isNewUser = true;
      const [created] = await User.create(
        [
          {
            phone: normalizedPhone,
            name: typeof name === 'string' ? name.trim() : '',
            isPhoneVerified: true,
            isActive: true,
            lastLoginAt: now
          }
        ],
        { session }
      );
      user = created;
    } else {
      if (!user.isActive) {
        throw ApiError.forbidden('Customer account is deactivated', 'ACCOUNT_INACTIVE');
      }
      user.isPhoneVerified = true;
      user.lastLoginAt = now;
      if (typeof name === 'string' && name.trim() && !user.name) {
        user.name = name.trim();
      }
      await user.save({ session });
    }

    refreshRecord = await createRefreshTokenRecord(
      {
        subjectId: user._id,
        subjectRole: 'customer',
        userAgent,
        ipAddress,
        session
      },
      env
    );
  });

  const accessToken = signAccessToken(
    {
      subjectId: user._id,
      role: 'customer'
    },
    env
  );

  return {
    user: user.toSafeJSON(),
    isNewUser,
    accessToken,
    refreshToken: refreshRecord.rawRefreshToken
  };
}

async function loginDeliveryPartner({ identifier, password, userAgent = '', ipAddress = '' }, env) {
  const trimmed = String(identifier || '').trim();
  const isEmail = trimmed.includes('@');
  const query = isEmail ? { email: trimmed.toLowerCase() } : { phone: normalizePhone(trimmed) };

  const partner = await DeliveryPartner.findOne(query).select('+passwordHash');
  const valid = await verifyPassword(password, partner ? partner.passwordHash : DUMMY_BCRYPT_HASH);

  if (!partner || !valid) {
    throw ApiError.unauthorized('Invalid credentials', 'INVALID_CREDENTIALS');
  }

  if (!partner.isActive) {
    throw ApiError.forbidden('Delivery partner account is deactivated', 'ACCOUNT_INACTIVE');
  }

  partner.lastLoginAt = new Date();
  await partner.save();

  const refreshRecord = await createRefreshTokenRecord(
    {
      subjectId: partner._id,
      subjectRole: 'delivery_partner',
      userAgent,
      ipAddress
    },
    env
  );

  const accessToken = signAccessToken(
    {
      subjectId: partner._id,
      role: 'delivery_partner'
    },
    env
  );

  return {
    deliveryPartner: partner.toSafeJSON(),
    accessToken,
    refreshToken: refreshRecord.rawRefreshToken
  };
}

async function loginAdmin({ email, password, req = null, userAgent = '', ipAddress = '' }, env) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const admin = await Admin.findOne({ email: normalizedEmail }).select('+passwordHash');
  const valid = await verifyPassword(password, admin ? admin.passwordHash : DUMMY_BCRYPT_HASH);

  if (!admin || !valid) {
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (!admin.isActive) {
    throw ApiError.forbidden('Admin account is deactivated', 'ACCOUNT_INACTIVE');
  }

  admin.lastLoginAt = new Date();
  await admin.save();

  const refreshRecord = await createRefreshTokenRecord(
    {
      subjectId: admin._id,
      subjectRole: 'admin',
      userAgent,
      ipAddress
    },
    env
  );

  const accessToken = signAccessToken(
    {
      subjectId: admin._id,
      role: 'admin',
      adminLevel: admin.role
    },
    env
  );

  await recordAuditLog({
    actorRole: 'admin',
    actorId: admin._id,
    action: 'ADMIN_LOGIN',
    resourceType: 'Admin',
    resourceId: admin._id.toString(),
    req
  });

  return {
    admin: admin.toSafeJSON(),
    accessToken,
    refreshToken: refreshRecord.rawRefreshToken
  };
}

async function refreshMobileSession({ refreshToken, userAgent = '', ipAddress = '' }, env) {
  const result = await rotateRefreshToken(
    {
      rawRefreshToken: refreshToken,
      allowedRoles: ['customer', 'delivery_partner'],
      userAgent,
      ipAddress
    },
    env
  );

  return {
    accessToken: result.accessToken,
    refreshToken: result.rawRefreshToken,
    role: result.role
  };
}

async function refreshAdminSession({ refreshToken, userAgent = '', ipAddress = '' }, env) {
  const result = await rotateRefreshToken(
    {
      rawRefreshToken: refreshToken,
      allowedRoles: ['admin'],
      userAgent,
      ipAddress
    },
    env
  );

  return {
    admin: result.actor.toSafeJSON(),
    accessToken: result.accessToken,
    refreshToken: result.rawRefreshToken
  };
}

async function logoutSession({ rawRefreshToken, subjectId, subjectRole, allSessions = false }, env) {
  await revokeTokens(
    {
      rawRefreshToken,
      subjectId,
      subjectRole,
      allSessions
    },
    env
  );
}

module.exports = {
  requestCustomerOtp,
  verifyCustomerOtp,
  loginDeliveryPartner,
  loginAdmin,
  refreshMobileSession,
  refreshAdminSession,
  logoutSession
};
