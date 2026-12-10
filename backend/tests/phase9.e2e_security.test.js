const crypto = require('crypto');
const request = require('supertest');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const otpProvider = require('../src/integrations/otpProvider');
const razorpayProvider = require('../src/integrations/razorpayProvider');
const { processOutboxBatch } = require('../src/jobs/fcmOutboxWorker');
const { Admin } = require('../src/models/Admin');
const { User } = require('../src/models/User');
const { Address } = require('../src/models/Address');
const { Category } = require('../src/models/Category');
const { Product } = require('../src/models/Product');
const { Cart } = require('../src/models/Cart');
const { Coupon } = require('../src/models/Coupon');
const { CouponUsage } = require('../src/models/CouponUsage');
const { Order } = require('../src/models/Order');
const { Payment } = require('../src/models/Payment');
const { DeliveryPartner } = require('../src/models/DeliveryPartner');
const { DeliverySettlement } = require('../src/models/DeliverySettlement');
const { DeliveryPayout } = require('../src/models/DeliveryPayout');
const { Notification } = require('../src/models/Notification');
const { NotificationReceipt } = require('../src/models/NotificationReceipt');
const { NotificationOutbox } = require('../src/models/NotificationOutbox');
const { StoreSettings } = require('../src/models/StoreSettings');
const { OtpChallenge } = require('../src/models/OtpChallenge');
const { RefreshToken } = require('../src/models/RefreshToken');
const { AuditLog } = require('../src/models/AuditLog');
const { hashPassword } = require('../src/utils/crypto');

describe('Phase 9 — Multi-Actor E2E Journey, Full Notification Coverage & Security Audit', () => {
  let app;
  let env;
  const RZP_KEY_SECRET = 'phase9_rzp_secret_key_32_chars_min';
  const RZP_WEBHOOK_SECRET = 'phase9_rzp_webhook_secret_32_chars';

  beforeAll(() => {
    env = loadEnv(
      {
        ...process.env,
        OTP_IP_RATE_LIMIT_MAX: '200',
        OTP_PHONE_RATE_LIMIT_MAX: '50',
        RAZORPAY_KEY_ID: 'rzp_test_phase9',
        RAZORPAY_KEY_SECRET: RZP_KEY_SECRET,
        RAZORPAY_WEBHOOK_SECRET: RZP_WEBHOOK_SECRET
      },
      { loadDotenv: false, forceReload: false }
    );
    app = createApp(env);
  });

  beforeEach(async () => {
    await Promise.all([
      Admin.deleteMany({}),
      User.deleteMany({}),
      Address.deleteMany({}),
      Category.deleteMany({}),
      Product.deleteMany({}),
      Cart.deleteMany({}),
      Coupon.deleteMany({}),
      CouponUsage.deleteMany({}),
      Order.deleteMany({}),
      Payment.deleteMany({}),
      DeliveryPartner.deleteMany({}),
      DeliverySettlement.deleteMany({}),
      DeliveryPayout.deleteMany({}),
      Notification.deleteMany({}),
      NotificationReceipt.deleteMany({}),
      NotificationOutbox.deleteMany({}),
      StoreSettings.deleteMany({}),
      OtpChallenge.deleteMany({}),
      RefreshToken.deleteMany({}),
      AuditLog.deleteMany({})
    ]);

    await StoreSettings.create({
      key: 'default',
      freeDeliveryThresholdPaise: 50000,
      deliveryFeePaise: 4000
    });

    await Admin.create({
      name: 'E2E Admin',
      email: 'e2e.admin@freshbasket.local',
      passwordHash: await hashPassword('AdminE2E#123'),
      role: 'admin',
      isActive: true
    });
  });

  async function registerCustomer(phone, name) {
    let otp;
    const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async (p) => {
      otp = p.otp;
      return { delivered: true };
    });
    await request(app).post('/api/v1/auth/customer/otp/request').send({ phone });
    const verifyRes = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone, otp, name, role: 'admin' }); // Attempt role spoofing
    spy.mockRestore();
    expect(verifyRes.body.data.user.role).toBe('customer');
    return {
      token: verifyRes.body.data.accessToken,
      userId: verifyRes.body.data.user.id
    };
  }

  test('complete multi-actor Razorpay E2E journey with full notification lifecycle and dashboard accounting', async () => {
    const adminLogin = await request(app).post('/api/v1/auth/admin/login').send({
      email: 'e2e.admin@freshbasket.local',
      password: 'AdminE2E#123'
    });
    const adminToken = adminLogin.body.data.accessToken;

    const catRes = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Fruits', slug: 'fruits', displayOrder: 1 });
    const categoryId = catRes.body.data.category.id;

    const prodRes = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Alphonso Mangoes',
        sku: 'FRT-MNG-01',
        categoryId,
        unitType: 'kg',
        unitValue: 1,
        sellingPricePaise: 25000,
        mrpPaise: 30000,
        stock: 10
      });
    const productId = prodRes.body.data.product.id;

    const partnerCreate = await request(app)
      .post('/api/v1/admin/delivery-partners')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Arjun Partner',
        phone: '+919900990001',
        password: 'PartnerE2E#123',
        maxActiveDeliveries: 3
      });
    const partnerId = partnerCreate.body.data.deliveryPartner.id;

    const partnerLogin = await request(app)
      .post('/api/v1/auth/delivery/login')
      .send({ identifier: '+919900990001', password: 'PartnerE2E#123' });
    const partnerToken = partnerLogin.body.data.accessToken;

    await request(app)
      .patch('/api/v1/delivery/availability')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ isAvailable: true });

    const { token: custToken, userId: custId } = await registerCustomer('+919876590001', 'Meera');
    const addrRes = await request(app)
      .post('/api/v1/users/addresses')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        label: 'Home',
        recipientName: 'Meera',
        phone: '+919876590001',
        line1: '55 Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560038'
      });
    const addressId = addrRes.body.data.address.id;

    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ productId, quantity: 1 });

    const rzpSpy = jest.spyOn(razorpayProvider, 'createOrder').mockResolvedValueOnce({
      id: 'order_rzp_e2e_1',
      amount: 29000,
      currency: 'INR'
    });
    const placeRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .set('Idempotency-Key', 'e2e-rzp-key-1')
      .send({ addressId, paymentMethod: 'RAZORPAY' });
    rzpSpy.mockRestore();

    expect(placeRes.status).toBe(201);
    const orderId = placeRes.body.data.order.id;

    const sig = crypto
      .createHmac('sha256', RZP_KEY_SECRET)
      .update('order_rzp_e2e_1|pay_rzp_e2e_1')
      .digest('hex');

    const fetchPaySpy = jest.spyOn(razorpayProvider, 'fetchPayment').mockResolvedValueOnce({
      id: 'pay_rzp_e2e_1',
      order_id: 'order_rzp_e2e_1',
      amount: 29000,
      currency: 'INR',
      status: 'captured'
    });
    const verifyPay = await request(app)
      .post('/api/v1/payments/razorpay/verify')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        orderId,
        razorpayOrderId: 'order_rzp_e2e_1',
        razorpayPaymentId: 'pay_rzp_e2e_1',
        razorpaySignature: sig
      });
    fetchPaySpy.mockRestore();
    expect(verifyPay.status).toBe(200);

    // Admin Confirm -> Pack -> Assign
    await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CONFIRMED' });
    await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'PACKED' });
    await request(app)
      .post(`/api/v1/admin/orders/${orderId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ deliveryPartnerId: partnerId });

    // Partner Accept -> Pick Up -> Out for Delivery
    await request(app)
      .post(`/api/v1/delivery/orders/${orderId}/respond`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ action: 'ACCEPT' });
    await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ status: 'PICKED_UP' });
    await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ status: 'OUT_FOR_DELIVERY' });

    const custOrder = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${custToken}`);
    const otp = custOrder.body.data.order.deliveryOtp;
    expect(otp).toMatch(/^\d{6}$/);

    const deliverRes = await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ status: 'DELIVERED', deliveryOtp: otp });
    expect(deliverRes.status).toBe(200);

    // Process outbox worker (local console/noop mode)
    const outboxResult = await processOutboxBatch({ env, limit: 30 });
    expect(outboxResult.sent).toBeGreaterThanOrEqual(8);

    // Audit full notification coverage for customer & partner
    const custNotifs = await request(app)
      .get('/api/v1/notifications?limit=50')
      .set('Authorization', `Bearer ${custToken}`);
    const custTitles = custNotifs.body.data.notifications.map((n) => n.title);
    expect(custTitles.some((t) => t.includes('Placed'))).toBe(true);
    expect(custTitles.some((t) => t.includes('CONFIRMED'))).toBe(true);
    expect(custTitles.some((t) => t.includes('PACKED'))).toBe(true);
    expect(custTitles.some((t) => t.includes('Assigned'))).toBe(true);
    expect(custTitles.some((t) => t.includes('Accepted'))).toBe(true);
    expect(custTitles.some((t) => t.includes('Picked Up'))).toBe(true);
    expect(custTitles.some((t) => t.includes('Out for Delivery'))).toBe(true);
    expect(custTitles.some((t) => t.includes('Delivered'))).toBe(true);

    const partnerNotifs = await request(app)
      .get('/api/v1/notifications?limit=50')
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(partnerNotifs.body.data.notifications.some((n) => n.type === 'DELIVERY_ASSIGNMENT')).toBe(
      true
    );

    // Dashboard revenue reflects captured 29000 paise accurately
    const dashRes = await request(app)
      .get('/api/v1/admin/dashboard?days=7')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashRes.body.data.kpis.grossSalesPaise).toBe(29000);
    expect(dashRes.body.data.kpis.netRevenuePaise).toBe(29000);
    expect(await User.countDocuments({ _id: custId })).toBe(1);
  });

  test('security audit: enforces RBAC, IDOR isolation, and admin CSRF origin/token checks', async () => {
    const adminLogin = await request(app).post('/api/v1/auth/admin/login').send({
      email: 'e2e.admin@freshbasket.local',
      password: 'AdminE2E#123'
    });
    const cookies = adminLogin.headers['set-cookie'];

    const { token: c1Token } = await registerCustomer('+919876590002', 'Cust A');
    const { token: c2Token } = await registerCustomer('+919876590003', 'Cust B');

    const addrRes = await request(app)
      .post('/api/v1/users/addresses')
      .set('Authorization', `Bearer ${c1Token}`)
      .send({
        label: 'Home',
        recipientName: 'Cust A',
        phone: '+919876590002',
        line1: '1 Park Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001'
      });
    const c1AddressId = addrRes.body.data.address.id;

    // Cross-customer IDOR on address delete
    const idorAddr = await request(app)
      .delete(`/api/v1/users/addresses/${c1AddressId}`)
      .set('Authorization', `Bearer ${c2Token}`);
    expect(idorAddr.status).toBe(404);

    // Customer blocked from admin & delivery endpoints
    const custAdminAttempt = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${c1Token}`);
    expect(custAdminAttempt.status).toBe(403);

    const custDeliveryAttempt = await request(app)
      .get('/api/v1/delivery/orders')
      .set('Authorization', `Bearer ${c1Token}`);
    expect(custDeliveryAttempt.status).toBe(403);

    // Admin refresh without X-CSRF-Token rejected
    const missingCsrf = await request(app)
      .post('/api/v1/auth/admin/refresh')
      .set('Cookie', cookies);
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.error.code).toBe('CSRF_INVALID');

    // Admin refresh with disallowed Origin rejected
    const badOrigin = await request(app)
      .post('/api/v1/auth/admin/refresh')
      .set('Origin', 'https://evil.example.com')
      .set('Cookie', cookies);
    expect(badOrigin.status).toBe(403);
  });
});
