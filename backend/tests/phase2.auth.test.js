const request = require('supertest');
const jwt = require('jsonwebtoken');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const otpProvider = require('../src/integrations/otpProvider');
const { User } = require('../src/models/User');
const { OtpChallenge } = require('../src/models/OtpChallenge');
const { DeliveryPartner } = require('../src/models/DeliveryPartner');
const { Admin } = require('../src/models/Admin');
const { RefreshToken } = require('../src/models/RefreshToken');
const { AuditLog } = require('../src/models/AuditLog');
const { hashPassword } = require('../src/utils/crypto');

describe('Phase 2 — Authentication, OTP, JWT Rotation, Cookies/CSRF & RBAC', () => {
  let app;
  let env;

  beforeAll(() => {
    env = loadEnv(
      {
        ...process.env,
        OTP_IP_RATE_LIMIT_MAX: '200',
        OTP_PHONE_RATE_LIMIT_MAX: '50'
      },
      { loadDotenv: false, forceReload: false }
    );
    app = createApp(env);
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      OtpChallenge.deleteMany({}),
      DeliveryPartner.deleteMany({}),
      Admin.deleteMany({}),
      RefreshToken.deleteMany({}),
      AuditLog.deleteMany({})
    ]);
  });

  function extractCookie(setCookieHeaders, name) {
    if (!Array.isArray(setCookieHeaders)) return null;
    const match = setCookieHeaders.find((c) => c.startsWith(`${name}=`));
    if (!match) return null;
    const value = match.split(';')[0].slice(name.length + 1);
    return { raw: match, value };
  }

  test('Customer registers and logs in via Phone + OTP (hashed in DB, never exposed in API)', async () => {
    let capturedOtp = null;
    const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: true, channel: 'console' };
    });

    const reqRes = await request(app)
      .post('/api/v1/auth/customer/otp/request')
      .send({ phone: '9876543210' });

    expect(reqRes.status).toBe(200);
    expect(reqRes.body.success).toBe(true);
    expect(reqRes.body.data.phone).toBe('+919876543210');
    expect(JSON.stringify(reqRes.body)).not.toContain(capturedOtp);
    expect(capturedOtp).toMatch(/^\d{6}$/);

    // Verify OTP is stored hashed, never plaintext
    const challenge = await OtpChallenge.findOne({ phone: '+919876543210' });
    expect(challenge).not.toBeNull();
    expect(challenge.otpHash).not.toBe(capturedOtp);
    expect(challenge.otpHash).toHaveLength(64);

    // First verification registers user (201)
    const verifyRes = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone: '9876543210', otp: capturedOtp, name: 'Aarav Sharma' });

    expect(verifyRes.status).toBe(201);
    expect(verifyRes.body.success).toBe(true);
    expect(verifyRes.body.data.isNewUser).toBe(true);
    expect(verifyRes.body.data.user.phone).toBe('+919876543210');
    expect(verifyRes.body.data.user.name).toBe('Aarav Sharma');
    expect(verifyRes.body.data.accessToken).toBeDefined();
    expect(verifyRes.body.data.refreshToken).toBeDefined();

    // Challenge is deleted on success (OTP cannot be replayed)
    const remainingChallenge = await OtpChallenge.findOne({ phone: '+919876543210' });
    expect(remainingChallenge).toBeNull();

    const replayRes = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone: '9876543210', otp: capturedOtp });
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('OTP_INVALID_OR_EXPIRED');

    // Refresh token stored hashed in DB, never plaintext
    const rtDoc = await RefreshToken.findOne({ subjectRole: 'customer' });
    expect(rtDoc).not.toBeNull();
    expect(rtDoc.tokenHash).not.toBe(verifyRes.body.data.refreshToken);

    spy.mockRestore();
  });

  test('OTP enforces resend cooldown, expiry, and maximum verification attempts lockout', async () => {
    let capturedOtp = null;
    const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: true, channel: 'console' };
    });

    await request(app).post('/api/v1/auth/customer/otp/request').send({ phone: '+919876500001' });

    // Immediate resend hits 429 OTP_COOLDOWN
    const cooldownRes = await request(app)
      .post('/api/v1/auth/customer/otp/request')
      .send({ phone: '+919876500001' });
    expect(cooldownRes.status).toBe(429);
    expect(cooldownRes.body.error.code).toBe('OTP_COOLDOWN');

    // 4 wrong attempts -> 401, 5th wrong attempt -> 429 OTP_LOCKED
    for (let i = 0; i < 4; i++) {
      const bad = await request(app)
        .post('/api/v1/auth/customer/otp/verify')
        .send({ phone: '+919876500001', otp: '000000' === capturedOtp ? '000001' : '000000' });
      expect(bad.status).toBe(401);
    }

    const lockedRes = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone: '+919876500001', otp: '000000' === capturedOtp ? '000001' : '000000' });
    expect(lockedRes.status).toBe(429);
    expect(lockedRes.body.error.code).toBe('OTP_LOCKED');

    // Even valid OTP is blocked while locked
    const validWhileLocked = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone: '+919876500001', otp: capturedOtp });
    expect(validWhileLocked.status).toBe(429);
    expect(validWhileLocked.body.error.code).toBe('OTP_LOCKED');

    // Expired OTP check on another number
    await request(app).post('/api/v1/auth/customer/otp/request').send({ phone: '+919876500002' });
    await OtpChallenge.updateOne(
      { phone: '+919876500002' },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    const expiredRes = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone: '+919876500002', otp: capturedOtp });
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('OTP_INVALID_OR_EXPIRED');

    spy.mockRestore();
  });

  test('otpProvider logs OTP in development console mode and never in production', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    await otpProvider.sendOtp(
      { phone: '+919876543210', otp: '654321', expiresInSeconds: 300 },
      { NODE_ENV: 'development', OTP_MODE: 'console' }
    );
    expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining('654321'));
    infoSpy.mockRestore();

    await expect(
      otpProvider.sendOtp(
        { phone: '+919876543210', otp: '654321', expiresInSeconds: 300 },
        { NODE_ENV: 'production', OTP_MODE: 'console' }
      )
    ).rejects.toThrow(/production/i);
  });

  test('Refresh token rotation & reuse detection revokes entire token family', async () => {
    let capturedOtp = null;
    const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: true, channel: 'console' };
    });

    await request(app).post('/api/v1/auth/customer/otp/request').send({ phone: '+919876500003' });
    const loginRes = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone: '+919876500003', otp: capturedOtp });

    const rt1 = loginRes.body.data.refreshToken;
    const refreshRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: rt1 });
    expect(refreshRes.status).toBe(200);
    const rt2 = refreshRes.body.data.refreshToken;
    expect(rt2).toBeDefined();
    expect(rt2).not.toBe(rt1);

    // Reusing rt1 triggers reuse detection and revokes rt2's family
    const reuseRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: rt1 });
    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    const rt2AfterReuse = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: rt2 });
    expect(rt2AfterReuse.status).toBe(401);

    spy.mockRestore();
  });

  test('Delivery partner password login, logout, and invalid credentials handling', async () => {
    const passwordHash = await hashPassword('DeliveryPass@123', 10);
    await DeliveryPartner.create({
      name: 'Vikram Singh',
      phone: '+919811112222',
      email: 'vikram@freshbasket.local',
      passwordHash,
      vehicleType: 'BIKE',
      isVerified: true,
      isActive: true
    });

    const badPassRes = await request(app)
      .post('/api/v1/auth/delivery/login')
      .send({ identifier: 'vikram@freshbasket.local', password: 'WrongPassword!' });
    expect(badPassRes.status).toBe(401);
    expect(badPassRes.body.error.code).toBe('INVALID_CREDENTIALS');

    const loginRes = await request(app)
      .post('/api/v1/auth/delivery/login')
      .send({ identifier: '9811112222', password: 'DeliveryPass@123' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.deliveryPartner.role).toBe('delivery_partner');
    expect(loginRes.body.data.deliveryPartner.passwordHash).toBeUndefined();
    expect(loginRes.body.data.accessToken).toBeDefined();
    expect(loginRes.body.data.refreshToken).toBeDefined();

    // Protected /auth/me succeeds
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.role).toBe('delivery_partner');

    // RBAC: delivery partner cannot access customer-only /users/profile
    const forbiddenRes = await request(app)
      .get('/api/v1/users/profile')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`);
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.error.code).toBe('FORBIDDEN');

    // Logout revokes refresh token
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
      .send({ refreshToken: loginRes.body.data.refreshToken });
    expect(logoutRes.status).toBe(200);
  });

  test('Admin browser login sets HttpOnly cookie + CSRF token and enforces CSRF on refresh/logout', async () => {
    const passwordHash = await hashPassword('AdminStrongPass!99', 10);
    await Admin.create({
      name: 'Super Admin',
      email: 'admin@freshbasket.local',
      passwordHash,
      role: 'super_admin',
      isActive: true
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/admin/login')
      .send({ email: 'admin@freshbasket.local', password: 'AdminStrongPass!99' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.admin.role).toBe('admin');
    expect(loginRes.body.data.accessToken).toBeDefined();
    expect(loginRes.body.data.refreshToken).toBeUndefined();

    const setCookies = loginRes.headers['set-cookie'];
    const refreshCookie = extractCookie(setCookies, 'fb_admin_refresh');
    const csrfCookie = extractCookie(setCookies, 'XSRF-TOKEN');

    expect(refreshCookie).not.toBeNull();
    expect(refreshCookie.raw).toMatch(/HttpOnly/i);
    expect(refreshCookie.raw).toMatch(/SameSite=Strict/i);
    expect(refreshCookie.raw).toMatch(/Path=\/api\/v1\/auth\/admin/i);
    expect(csrfCookie).not.toBeNull();

    // Refresh without CSRF header fails (403 CSRF_INVALID)
    const noCsrfRes = await request(app)
      .post('/api/v1/auth/admin/refresh')
      .set('Cookie', [`fb_admin_refresh=${refreshCookie.value}`, `XSRF-TOKEN=${csrfCookie.value}`]);
    expect(noCsrfRes.status).toBe(403);
    expect(noCsrfRes.body.error.code).toBe('CSRF_INVALID');

    // Refresh with matching CSRF header succeeds and rotates cookies
    const refreshRes = await request(app)
      .post('/api/v1/auth/admin/refresh')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', [`fb_admin_refresh=${refreshCookie.value}`, `XSRF-TOKEN=${csrfCookie.value}`])
      .set('X-CSRF-Token', csrfCookie.value);

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeDefined();

    const rotatedRefresh = extractCookie(refreshRes.headers['set-cookie'], 'fb_admin_refresh');
    const rotatedCsrf = extractCookie(refreshRes.headers['set-cookie'], 'XSRF-TOKEN');

    // Admin logout clears cookies and revokes session
    const logoutRes = await request(app)
      .post('/api/v1/auth/admin/logout')
      .set('Authorization', `Bearer ${refreshRes.body.data.accessToken}`)
      .set('Cookie', [`fb_admin_refresh=${rotatedRefresh.value}`, `XSRF-TOKEN=${rotatedCsrf.value}`])
      .set('X-CSRF-Token', rotatedCsrf.value);

    expect(logoutRes.status).toBe(200);
  });

  test('Protected routes reject missing, malformed, and expired JWT access tokens', async () => {
    const noAuth = await request(app).get('/api/v1/auth/me');
    expect(noAuth.status).toBe(401);

    const badJwt = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not.a.valid.jwt');
    expect(badJwt.status).toBe(401);
    expect(badJwt.body.error.code).toBe('INVALID_TOKEN');

    const expiredToken = jwt.sign(
      { role: 'customer', tokenType: 'access' },
      env.JWT_ACCESS_SECRET,
      { subject: '507f1f77bcf86cd799439011', issuer: 'freshbasket-api', expiresIn: '-10s' }
    );
    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('TOKEN_EXPIRED');
  });
});
