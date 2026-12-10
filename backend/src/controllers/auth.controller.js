const authService = require('../services/auth.service');
const { generateOpaqueToken } = require('../utils/crypto');
const { sendSuccess } = require('../utils/ApiResponse');
const { ApiError } = require('../utils/ApiError');

const ADMIN_REFRESH_COOKIE = 'fb_admin_refresh';
const CSRF_COOKIE = 'XSRF-TOKEN';

function setAdminAuthCookies(res, refreshToken, env) {
  const maxAgeMs = env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000;
  const csrfToken = generateOpaqueToken(32);

  res.cookie(ADMIN_REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: `${env.API_PREFIX}/auth/admin`,
    maxAge: maxAgeMs
  });

  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/',
    maxAge: maxAgeMs
  });
}

function clearAdminAuthCookies(res, env) {
  res.clearCookie(ADMIN_REFRESH_COOKIE, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: `${env.API_PREFIX}/auth/admin`
  });

  res.clearCookie(CSRF_COOKIE, {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/'
  });
}

function createAuthController(env) {
  return {
    async requestCustomerOtp(req, res) {
      const data = await authService.requestCustomerOtp(req.body, env);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'OTP sent successfully',
        data
      });
    },

    async verifyCustomerOtp(req, res) {
      const data = await authService.verifyCustomerOtp(
        {
          ...req.body,
          userAgent: req.get('user-agent'),
          ipAddress: req.ip
        },
        env
      );
      return sendSuccess(res, {
        statusCode: data.isNewUser ? 201 : 200,
        message: data.isNewUser ? 'Registration and login successful' : 'Login successful',
        data
      });
    },

    async loginDeliveryPartner(req, res) {
      const data = await authService.loginDeliveryPartner(
        {
          ...req.body,
          userAgent: req.get('user-agent'),
          ipAddress: req.ip
        },
        env
      );
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Delivery partner login successful',
        data
      });
    },

    async loginAdmin(req, res) {
      const result = await authService.loginAdmin(
        {
          ...req.body,
          req,
          userAgent: req.get('user-agent'),
          ipAddress: req.ip
        },
        env
      );

      setAdminAuthCookies(res, result.refreshToken, env);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Admin login successful',
        data: {
          admin: result.admin,
          accessToken: result.accessToken
        }
      });
    },

    async refreshMobile(req, res) {
      const data = await authService.refreshMobileSession(
        {
          refreshToken: req.body.refreshToken,
          userAgent: req.get('user-agent'),
          ipAddress: req.ip
        },
        env
      );

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Token refreshed successfully',
        data
      });
    },

    async refreshAdmin(req, res) {
      const rawRefreshToken = req.cookies?.[ADMIN_REFRESH_COOKIE];
      if (!rawRefreshToken) {
        throw ApiError.unauthorized('Admin refresh cookie missing', 'UNAUTHORIZED');
      }

      const result = await authService.refreshAdminSession(
        {
          refreshToken: rawRefreshToken,
          userAgent: req.get('user-agent'),
          ipAddress: req.ip
        },
        env
      );

      setAdminAuthCookies(res, result.refreshToken, env);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Admin session refreshed successfully',
        data: {
          admin: result.admin,
          accessToken: result.accessToken
        }
      });
    },

    async logoutMobile(req, res) {
      if (req.user.role === 'admin') {
        throw ApiError.forbidden('Use /auth/admin/logout for admin browser sessions', 'FORBIDDEN');
      }

      await authService.logoutSession(
        {
          rawRefreshToken: req.body.refreshToken,
          subjectId: req.user.id,
          subjectRole: req.user.role,
          allSessions: req.body.allSessions
        },
        env
      );

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Logged out successfully',
        data: null
      });
    },

    async logoutAdmin(req, res) {
      const rawRefreshToken = req.cookies?.[ADMIN_REFRESH_COOKIE];
      const allSessions = Boolean(req.body?.allSessions);

      if (rawRefreshToken || allSessions) {
        await authService.logoutSession(
          {
            rawRefreshToken,
            subjectId: req.user.id,
            subjectRole: 'admin',
            allSessions: allSessions || !rawRefreshToken
          },
          env
        );
      }

      clearAdminAuthCookies(res, env);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Admin logged out successfully',
        data: null
      });
    },

    async me(req, res) {
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Authenticated user retrieved',
        data: {
          role: req.user.role,
          profile: req.user.actor.toSafeJSON()
        }
      });
    }
  };
}

module.exports = {
  createAuthController,
  ADMIN_REFRESH_COOKIE,
  CSRF_COOKIE
};
