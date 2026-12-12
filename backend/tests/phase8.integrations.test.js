const request = require('supertest');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const otpProvider = require('../src/integrations/otpProvider');
const fcmProvider = require('../src/integrations/fcmProvider');
const cloudinaryProvider = require('../src/integrations/cloudinaryProvider');
const { processOutboxBatch } = require('../src/jobs/fcmOutboxWorker');
const { createNotification } = require('../src/services/notification.service');
const { cleanupAbandonedUploads } = require('../src/services/media.service');
const { Admin } = require('../src/models/Admin');
const { User } = require('../src/models/User');
const { DeliveryPartner } = require('../src/models/DeliveryPartner');
const { Notification } = require('../src/models/Notification');
const { NotificationReceipt } = require('../src/models/NotificationReceipt');
const { NotificationOutbox } = require('../src/models/NotificationOutbox');
const { MediaAsset } = require('../src/models/MediaAsset');
const { AuditLog } = require('../src/models/AuditLog');
const { OtpChallenge } = require('../src/models/OtpChallenge');
const { RefreshToken } = require('../src/models/RefreshToken');
const { hashPassword } = require('../src/utils/crypto');

describe('Phase 8 — FCM Outbox, Cloudinary Signed Verification, Location Privacy & Maps Proxy', () => {
  let app;
  let env;
  let adminToken;
  let customerToken;
  let customerId;
  let partnerToken;
  let partnerId;

  beforeAll(() => {
    env = loadEnv(
      {
        ...process.env,
        OTP_IP_RATE_LIMIT_MAX: '200',
        OTP_PHONE_RATE_LIMIT_MAX: '50',
        CLOUDINARY_CLOUD_NAME: 'freshbasket-test',
        CLOUDINARY_API_KEY: 'cl_test_key_123',
        CLOUDINARY_API_SECRET: 'cl_super_secret_should_never_leak'
      },
      { loadDotenv: false, forceReload: false }
    );
    app = createApp(env);
  });

  beforeEach(async () => {
    await Promise.all([
      Admin.deleteMany({}),
      User.deleteMany({}),
      DeliveryPartner.deleteMany({}),
      Notification.deleteMany({}),
      NotificationReceipt.deleteMany({}),
      NotificationOutbox.deleteMany({}),
      MediaAsset.deleteMany({}),
      AuditLog.deleteMany({}),
      OtpChallenge.deleteMany({}),
      RefreshToken.deleteMany({})
    ]);

    await Admin.create({
      name: 'Phase 8 Admin',
      email: 'p8admin@freshbasket.local',
      passwordHash: await hashPassword('AdminP8#123'),
      role: 'admin',
      isActive: true
    });
    const adminLogin = await request(app).post('/api/v1/auth/admin/login').send({
      email: 'p8admin@freshbasket.local',
      password: 'AdminP8#123'
    });
    adminToken = adminLogin.body.data.accessToken;

    let otp;
    const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async (p) => {
      otp = p.otp;
      return { delivered: true };
    });
    await request(app).post('/api/v1/auth/customer/otp/request').send({ phone: '+919876580001' });
    const verifyRes = await request(app).post('/api/v1/auth/customer/otp/verify').send({
      phone: '+919876580001',
      otp,
      name: 'Phase8 Customer'
    });
    spy.mockRestore();
    customerToken = verifyRes.body.data.accessToken;
    customerId = verifyRes.body.data.user.id;

    const partnerRes = await request(app)
      .post('/api/v1/admin/delivery-partners')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Phase8 Partner',
        phone: '+919900880001',
        password: 'PartnerP8#123'
      });
    partnerId = partnerRes.body.data.deliveryPartner.id;

    const partnerLogin = await request(app)
      .post('/api/v1/auth/delivery/login')
      .send({ identifier: '+919900880001', password: 'PartnerP8#123' });
    partnerToken = partnerLogin.body.data.accessToken;
  });

  test('FCM token lifecycle, NotificationOutbox deduplication, bounded retry, and invalid token pruning', async () => {
    const reg = await request(app)
      .post('/api/v1/users/fcm-token')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ token: 'valid-fcm-token-123456' });
    expect(reg.status).toBe(200);

    await request(app)
      .post('/api/v1/users/fcm-token')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ token: 'stale-fcm-token-123456' });

    // Duplicate eventKey must not create duplicate Notification or Outbox rows
    await createNotification({
      audienceType: 'USER',
      targetRole: 'customer',
      targetUserId: customerId,
      title: 'Order Placed',
      body: 'Order confirmed',
      eventKey: 'ORDER:123:PLACED'
    });
    await createNotification({
      audienceType: 'USER',
      targetRole: 'customer',
      targetUserId: customerId,
      title: 'Order Placed',
      body: 'Order confirmed',
      eventKey: 'ORDER:123:PLACED'
    });

    expect(await Notification.countDocuments({ eventKey: 'ORDER:123:PLACED' })).toBe(1);
    expect(await NotificationOutbox.countDocuments({})).toBe(1);

    // First attempt returns retryable transient error -> transitions to FAILED with backoff
    const fcmSpy = jest
      .spyOn(fcmProvider, 'sendMulticast')
      .mockResolvedValueOnce({
        mode: 'fcm',
        successCount: 0,
        failureCount: 2,
        invalidTokens: ['stale-fcm-token-123456'],
        retryable: true
      })
      .mockResolvedValueOnce({
        mode: 'fcm',
        successCount: 1,
        failureCount: 0,
        invalidTokens: [],
        retryable: false
      });

    const batch1 = await processOutboxBatch({ env, limit: 10 });
    expect(batch1.failed).toBe(1);

    // Stale token was pruned
    const userAfterPrune = await User.findById(customerId);
    expect(userAfterPrune.fcmTokens).toEqual(['valid-fcm-token-123456']);

    // Simulate backoff elapsed for retry -> succeeds
    await NotificationOutbox.updateMany({}, { $set: { nextRetryAt: new Date(Date.now() - 1000) } });
    const batch2 = await processOutboxBatch({ env, limit: 10 });
    expect(batch2.sent).toBe(1);
    fcmSpy.mockRestore();

    // Unregister token
    const del = await request(app)
      .delete('/api/v1/users/fcm-token')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ token: 'valid-fcm-token-123456' });
    expect(del.status).toBe(200);
    const userAfterDel = await User.findById(customerId);
    expect(userAfterDel.fcmTokens).toEqual([]);
  });

  test('Cloudinary signed upload validates MIME/size, verifies actual metadata, blocks arbitrary deletion, and cleans abandoned uploads', async () => {
    // Customer blocked
    const custForbidden = await request(app)
      .post('/api/v1/admin/uploads/signature')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ folder: 'products', mimeType: 'image/jpeg', fileSizeBytes: 1024 });
    expect(custForbidden.status).toBe(403);

    // Invalid MIME & oversized file blocked
    const badMime = await request(app)
      .post('/api/v1/admin/uploads/signature')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ folder: 'products', mimeType: 'application/pdf', fileSizeBytes: 1024 });
    expect(badMime.status).toBe(400);

    const tooBig = await request(app)
      .post('/api/v1/admin/uploads/signature')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ folder: 'products', mimeType: 'image/png', fileSizeBytes: 6 * 1024 * 1024 });
    expect(tooBig.status).toBe(400);

    // Valid signature -> backend generates publicId, never exposes secret
    const sigRes = await request(app)
      .post('/api/v1/admin/uploads/signature')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ folder: 'products', mimeType: 'image/jpeg', fileSizeBytes: 200000 });
    expect(sigRes.status).toBe(201);
    expect(sigRes.body.data.publicId).toMatch(/^freshbasket\/products\//);
    expect(JSON.stringify(sigRes.body)).not.toContain('cl_super_secret_should_never_leak');

    const publicId = sigRes.body.data.publicId;

    // Verify metadata with Cloudinary (mocked provider checks actual format/bytes)
    const metaSpy = jest.spyOn(cloudinaryProvider, 'fetchAssetMetadata').mockResolvedValueOnce({
      publicId,
      format: 'webp',
      bytes: 185000,
      secureUrl: `https://res.cloudinary.com/freshbasket-test/image/upload/${publicId}.webp`,
      resourceType: 'image'
    });
    const verifyRes = await request(app)
      .post('/api/v1/admin/uploads/verify')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ publicId, resourceType: 'Product' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.format).toBe('webp');
    metaSpy.mockRestore();

    // Arbitrary external publicId deletion blocked
    const arbitraryDel = await request(app)
      .delete('/api/v1/admin/uploads')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ publicId: 'external/someone-else-asset' });
    expect(arbitraryDel.status).toBe(404);

    // Verified asset deletion succeeds
    const destroySpy = jest
      .spyOn(cloudinaryProvider, 'destroyAsset')
      .mockResolvedValue({ result: 'ok' });
    const validDel = await request(app)
      .delete('/api/v1/admin/uploads')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ publicId });
    expect(validDel.status).toBe(200);

    // Abandoned SIGNED upload cleanup
    await MediaAsset.create({
      publicId: 'freshbasket/products/abandoned-1',
      folder: 'freshbasket/products',
      declaredMimeType: 'image/png',
      status: 'SIGNED',
      uploadedByAdminId: partnerId,
      expiresAt: new Date(Date.now() - 60000)
    });
    const cleaned = await cleanupAbandonedUploads({ env });
    expect(cleaned.cleaned).toBe(1);
    destroySpy.mockRestore();
  });

  test('delivery location endpoint rejects offline partners and Maps geocode degrades gracefully when unconfigured', async () => {
    // Partner is offline with 0 active orders -> 409
    const offlineLoc = await request(app)
      .patch('/api/v1/delivery/location')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ lat: 12.9716, lng: 77.5946 });
    expect(offlineLoc.status).toBe(409);

    // Toggle online -> location accepted
    await request(app)
      .patch('/api/v1/delivery/availability')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ isAvailable: true });

    const onlineLoc = await request(app)
      .patch('/api/v1/delivery/location')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ lat: 12.9716, lng: 77.5946 });
    expect(onlineLoc.status).toBe(200);

    // Maps geocode without GOOGLE_MAPS_GEOCODING_API_KEY returns 503 MAPS_NOT_CONFIGURED
    const geocodeRes = await request(app)
      .get('/api/v1/maps/geocode?address=MG%20Road%20Bengaluru')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(geocodeRes.status).toBe(503);
    expect(geocodeRes.body.error.code).toBe('MAPS_NOT_CONFIGURED');

    // Maps reverse-geocode without GOOGLE_MAPS_GEOCODING_API_KEY returns 503 MAPS_NOT_CONFIGURED
    const reverseUnconfigured = await request(app)
      .get('/api/v1/maps/reverse-geocode?lat=12.9716&lng=77.5946')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(reverseUnconfigured.status).toBe(503);
    expect(reverseUnconfigured.body.error.code).toBe('MAPS_NOT_CONFIGURED');
  });

  test('Maps reverse-geocode parses Indian address components and ignores establishment landmarks', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'OK',
        results: [
          {
            place_id: 'place_in_1',
            formatted_address: '12, Indiranagar 100 Feet Rd, Bengaluru, Karnataka 560038, India',
            address_components: [
              { long_name: '12', short_name: '12', types: ['street_number'] },
              { long_name: 'Indiranagar 100 Feet Rd', short_name: '100 Feet Rd', types: ['route'] },
              { long_name: 'HAL 2nd Stage', short_name: 'HAL 2nd Stage', types: ['sublocality_level_1', 'sublocality'] },
              { long_name: 'Nearby Coffee Shop', short_name: 'Coffee Shop', types: ['establishment', 'point_of_interest'] },
              { long_name: 'Bengaluru East', short_name: 'Bengaluru East', types: ['administrative_area_level_3'] },
              { long_name: 'Karnataka', short_name: 'KA', types: ['administrative_area_level_1'] },
              { long_name: '560038', short_name: '560038', types: ['postal_code'] }
            ]
          }
        ]
      })
    });

    const appWithMaps = createApp({
      ...env,
      GOOGLE_MAPS_GEOCODING_API_KEY: 'test-maps-key-for-unit-test'
    });
    try {
      const res = await request(appWithMaps)
        .get('/api/v1/maps/reverse-geocode?lat=12.9784&lng=77.6408')
        .set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        formattedAddress: '12, Indiranagar 100 Feet Rd, Bengaluru, Karnataka 560038, India',
        line1: '12, Indiranagar 100 Feet Rd',
        line2: 'HAL 2nd Stage',
        landmark: '',
        city: 'Bengaluru East',
        state: 'Karnataka',
        postalCode: '560038',
        lat: 12.9784,
        lng: 77.6408
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test('env validation rejects missing or placeholder NOMINATIM_USER_AGENT when GEOCODING_PROVIDER=nominatim', () => {
    expect(() =>
      loadEnv(
        {
          ...process.env,
          GEOCODING_PROVIDER: 'nominatim',
          NOMINATIM_USER_AGENT: 'FreshBasket/1.0 (https://example.com)'
        },
        { loadDotenv: false, forceReload: false }
      )
    ).toThrow(/NOMINATIM_USER_AGENT/);

    expect(() =>
      loadEnv(
        {
          ...process.env,
          GEOCODING_PROVIDER: 'nominatim',
          NOMINATIM_USER_AGENT: ''
        },
        { loadDotenv: false, forceReload: false }
      )
    ).toThrow(/NOMINATIM_USER_AGENT/);

    const valid = loadEnv(
      {
        ...process.env,
        GEOCODING_PROVIDER: 'nominatim',
        NOMINATIM_USER_AGENT: 'FreshBasketDev/1.0 (+https://freshbasket.local; ops@freshbasket.local)'
      },
      { loadDotenv: false, forceReload: false }
    );
    expect(valid.GEOCODING_PROVIDER).toBe('nominatim');
  });

  test('Nominatim provider maps Indian address, sends only coordinates + User-Agent, caches, and rate-limits globally', async () => {
    const callTimestamps = [];
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      callTimestamps.push(Date.now());
      expect(String(url)).toContain('nominatim.openstreetmap.org/reverse');
      expect(String(url)).not.toContain(customerId);
      expect(init.headers['User-Agent']).toBe(
        'FreshBasketDev/1.0 (+https://freshbasket.local; ops@freshbasket.local)'
      );
      expect(init.headers.Authorization).toBeUndefined();

      return {
        ok: true,
        status: 200,
        json: async () => ({
          display_name: '42, MG Road, Shivaji Nagar, Bengaluru, Karnataka 560001, India',
          address: {
            house_number: '42',
            road: 'MG Road',
            suburb: 'Shivaji Nagar',
            town: 'Bengaluru',
            state: 'Karnataka',
            postcode: '560001'
          }
        })
      };
    });

    const appNominatim = createApp({
      ...env,
      GEOCODING_PROVIDER: 'nominatim',
      NOMINATIM_BASE_URL: 'https://nominatim.openstreetmap.org',
      NOMINATIM_USER_AGENT: 'FreshBasketDev/1.0 (+https://freshbasket.local; ops@freshbasket.local)',
      NOMINATIM_MIN_INTERVAL_MS: 1000,
      NOMINATIM_MAX_QUEUE_WAIT_MS: 5000,
      NOMINATIM_TIMEOUT_MS: 5000,
      GEOCODING_CACHE_TTL_SECONDS: 3600,
      GEOCODING_CACHE_MAX_ENTRIES: 100
    });

    try {
      // 1. First lookup populates response + attribution
      const res1 = await request(appNominatim)
        .get('/api/v1/maps/reverse-geocode?lat=12.971601&lng=77.594601')
        .set('Authorization', `Bearer ${customerToken}`);

      expect(res1.status).toBe(200);
      expect(res1.body.data).toMatchObject({
        line1: '42, MG Road',
        line2: 'Shivaji Nagar',
        landmark: '',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        attribution: '© OpenStreetMap contributors'
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // 2. Second lookup within 5-decimal grid hits cache (fetch not called again)
      const resCached = await request(appNominatim)
        .get('/api/v1/maps/reverse-geocode?lat=12.971604&lng=77.594604')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(resCached.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // 3. Two distinct uncached coordinates concurrently -> serialized >= ~900ms apart
      const [rA, rB] = await Promise.all([
        request(appNominatim)
          .get('/api/v1/maps/reverse-geocode?lat=13.0010&lng=77.6010')
          .set('Authorization', `Bearer ${customerToken}`),
        request(appNominatim)
          .get('/api/v1/maps/reverse-geocode?lat=13.0020&lng=77.6020')
          .set('Authorization', `Bearer ${customerToken}`)
      ]);
      expect(rA.status).toBe(200);
      expect(rB.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(callTimestamps[2] - callTimestamps[1]).toBeGreaterThanOrEqual(850);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test('Nominatim provider handles timeout, 403, 429, 5xx, and queue overflow cleanly', async () => {
    let mode = '429';
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async () => {
      if (mode === 'timeout') {
        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        throw err;
      }
      if (mode === '403') {
        return { ok: false, status: 403, json: async () => ({}) };
      }
      if (mode === '429') {
        return { ok: false, status: 429, json: async () => ({}) };
      }
      if (mode === '500') {
        return { ok: false, status: 502, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ display_name: 'OK', address: { city: 'Bengaluru' } })
      };
    });

    const appNominatim = createApp({
      ...env,
      GEOCODING_PROVIDER: 'nominatim',
      NOMINATIM_BASE_URL: 'https://nominatim.openstreetmap.org',
      NOMINATIM_USER_AGENT: 'FreshBasketDev/1.0 (+https://freshbasket.local; ops@freshbasket.local)',
      NOMINATIM_MIN_INTERVAL_MS: 1000,
      NOMINATIM_MAX_QUEUE_WAIT_MS: 1200,
      NOMINATIM_TIMEOUT_MS: 1000,
      GEOCODING_CACHE_TTL_SECONDS: 0,
      GEOCODING_CACHE_MAX_ENTRIES: 0
    });

    try {
      mode = '429';
      const r429 = await request(appNominatim)
        .get('/api/v1/maps/reverse-geocode?lat=12.91&lng=77.51')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(r429.status).toBe(429);
      expect(r429.body.error.code).toBe('GEOCODING_RATE_LIMITED');

      mode = '403';
      const r403 = await request(appNominatim)
        .get('/api/v1/maps/reverse-geocode?lat=12.92&lng=77.52')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(r403.status).toBe(503);
      expect(r403.body.error.code).toBe('GEOCODING_UNAVAILABLE');

      mode = '500';
      const r500 = await request(appNominatim)
        .get('/api/v1/maps/reverse-geocode?lat=12.93&lng=77.53')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(r500.status).toBe(503);
      expect(r500.body.error.code).toBe('GEOCODING_UNAVAILABLE');

      mode = 'timeout';
      const rTimeout = await request(appNominatim)
        .get('/api/v1/maps/reverse-geocode?lat=12.94&lng=77.54')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(rTimeout.status).toBe(503);
      expect(rTimeout.body.error.code).toBe('GEOCODING_UNAVAILABLE');

      // Queue overflow: 3 concurrent calls with minIntervalMs=1000 and maxQueueWaitMs=1200 -> 3rd rejects fast with 429
      mode = 'ok';
      const burst = await Promise.all([
        request(appNominatim)
          .get('/api/v1/maps/reverse-geocode?lat=12.95&lng=77.55')
          .set('Authorization', `Bearer ${customerToken}`),
        request(appNominatim)
          .get('/api/v1/maps/reverse-geocode?lat=12.96&lng=77.56')
          .set('Authorization', `Bearer ${customerToken}`),
        request(appNominatim)
          .get('/api/v1/maps/reverse-geocode?lat=12.97&lng=77.57')
          .set('Authorization', `Bearer ${customerToken}`)
      ]);
      expect(burst.some((r) => r.status === 429 && r.body.error.code === 'GEOCODING_RATE_LIMITED')).toBe(
        true
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
