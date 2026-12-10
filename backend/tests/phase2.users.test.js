const request = require('supertest');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const otpProvider = require('../src/integrations/otpProvider');
const { User } = require('../src/models/User');
const { Address } = require('../src/models/Address');
const { Admin } = require('../src/models/Admin');
const { StoreSettings } = require('../src/models/StoreSettings');
const { OtpChallenge } = require('../src/models/OtpChallenge');
const { RefreshToken } = require('../src/models/RefreshToken');
const { seedInitialData } = require('../src/seeds/seedInitial');

describe('Phase 2 — Customer Profile, Addresses (Manual & Maps) & Idempotent Seeder', () => {
  let app;

  beforeAll(() => {
    const env = loadEnv(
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
      Address.deleteMany({}),
      Admin.deleteMany({}),
      StoreSettings.deleteMany({}),
      OtpChallenge.deleteMany({}),
      RefreshToken.deleteMany({})
    ]);
  });

  async function registerCustomer(phone, name) {
    let capturedOtp = null;
    const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: true, channel: 'console' };
    });

    await request(app).post('/api/v1/auth/customer/otp/request').send({ phone });
    const res = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone, otp: capturedOtp, name });

    spy.mockRestore();
    return res.body.data;
  }

  test('Customer profile update and FCM token registration work cleanly', async () => {
    const { accessToken } = await registerCustomer('+919876511111', 'Priya');

    const getRes = await request(app)
      .get('/api/v1/users/profile')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.user.name).toBe('Priya');

    const patchRes = await request(app)
      .patch('/api/v1/users/profile')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Priya Nair', email: 'priya@example.com' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.user.name).toBe('Priya Nair');
    expect(patchRes.body.data.user.email).toBe('priya@example.com');

    const fcmRes = await request(app)
      .post('/api/v1/users/fcm-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ token: 'fcm_device_token_sample_12345' });
    expect(fcmRes.status).toBe(200);
    expect(fcmRes.body.data.registered).toBe(true);
  });

  test('Address CRUD supports manual entry without Maps and GPS/Maps coordinates, with strict ownership', async () => {
    const customerA = await registerCustomer('+919876522221', 'Customer A');
    const customerB = await registerCustomer('+919876522222', 'Customer B');

    // Manual address without location
    const manualRes = await request(app)
      .post('/api/v1/users/addresses')
      .set('Authorization', `Bearer ${customerA.accessToken}`)
      .send({
        label: 'Home',
        recipientName: 'Customer A',
        phone: '9876522221',
        line1: '12 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001'
      });

    expect(manualRes.status).toBe(201);
    expect(manualRes.body.data.address.isDefault).toBe(true);
    expect(manualRes.body.data.address.location).toBeNull();

    // Address with Maps coordinates set as new default
    const mapsRes = await request(app)
      .post('/api/v1/users/addresses')
      .set('Authorization', `Bearer ${customerA.accessToken}`)
      .send({
        label: 'Work',
        recipientName: 'Customer A',
        phone: '+919876522221',
        line1: 'Tech Park Tower B',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560103',
        location: { lat: 12.9352, lng: 77.6245 },
        isDefault: true
      });

    expect(mapsRes.status).toBe(201);
    expect(mapsRes.body.data.address.isDefault).toBe(true);
    expect(mapsRes.body.data.address.location).toEqual({ lat: 12.9352, lng: 77.6245 });

    // Customer B cannot update or delete Customer A's address
    const forbiddenUpdate = await request(app)
      .patch(`/api/v1/users/addresses/${mapsRes.body.data.address.id}`)
      .set('Authorization', `Bearer ${customerB.accessToken}`)
      .send({ line1: 'Hijacked' });
    expect(forbiddenUpdate.status).toBe(404);

    // Deleting default promotes remaining address
    const deleteRes = await request(app)
      .delete(`/api/v1/users/addresses/${mapsRes.body.data.address.id}`)
      .set('Authorization', `Bearer ${customerA.accessToken}`);
    expect(deleteRes.status).toBe(200);

    const listRes = await request(app)
      .get('/api/v1/users/addresses')
      .set('Authorization', `Bearer ${customerA.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.addresses).toHaveLength(1);
    expect(listRes.body.data.addresses[0].isDefault).toBe(true);
  });

  test('seedInitialData creates StoreSettings and Admin idempotently', async () => {
    const first = await seedInitialData({
      adminEmail: 'seedadmin@freshbasket.local',
      adminPassword: 'SeedPassword!123',
      bcryptCost: 10
    });
    expect(first).toEqual({ storeSettingsReady: true, adminCreated: true });

    const second = await seedInitialData({
      adminEmail: 'seedadmin@freshbasket.local',
      adminPassword: 'SeedPassword!123',
      bcryptCost: 10
    });
    expect(second).toEqual({ storeSettingsReady: true, adminCreated: false });
    expect(await Admin.countDocuments({})).toBe(1);
    expect(await StoreSettings.countDocuments({})).toBe(1);
  });
});
