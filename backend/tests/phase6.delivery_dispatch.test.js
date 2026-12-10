const request = require('supertest');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const otpProvider = require('../src/integrations/otpProvider');
const { Admin } = require('../src/models/Admin');
const { User } = require('../src/models/User');
const { Address } = require('../src/models/Address');
const { Category } = require('../src/models/Category');
const { Product } = require('../src/models/Product');
const { Cart } = require('../src/models/Cart');
const { Order } = require('../src/models/Order');
const { Payment } = require('../src/models/Payment');
const { DeliveryPartner } = require('../src/models/DeliveryPartner');
const { CodCollection } = require('../src/models/CodCollection');
const { CodDeposit } = require('../src/models/CodDeposit');
const { DeliverySettlement } = require('../src/models/DeliverySettlement');
const { DeliveryPayout } = require('../src/models/DeliveryPayout');
const { Notification } = require('../src/models/Notification');
const { NotificationReceipt } = require('../src/models/NotificationReceipt');
const { StoreSettings } = require('../src/models/StoreSettings');
const { OtpChallenge } = require('../src/models/OtpChallenge');
const { RefreshToken } = require('../src/models/RefreshToken');
const { AuditLog } = require('../src/models/AuditLog');
const { hashPassword } = require('../src/utils/crypto');

describe('Phase 6 — Delivery Dispatch, HKDF/AES-GCM OTP, COD Deposits, Payouts & Notifications', () => {
  let app;
  let env;
  let adminToken;
  let customerToken;
  let customer2Token;
  let addressId;
  let product;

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
      Admin.deleteMany({}),
      User.deleteMany({}),
      Address.deleteMany({}),
      Category.deleteMany({}),
      Product.deleteMany({}),
      Cart.deleteMany({}),
      Order.deleteMany({}),
      Payment.deleteMany({}),
      DeliveryPartner.deleteMany({}),
      CodCollection.deleteMany({}),
      CodDeposit.deleteMany({}),
      DeliverySettlement.deleteMany({}),
      DeliveryPayout.deleteMany({}),
      Notification.deleteMany({}),
      NotificationReceipt.deleteMany({}),
      StoreSettings.deleteMany({}),
      OtpChallenge.deleteMany({}),
      RefreshToken.deleteMany({}),
      AuditLog.deleteMany({})
    ]);

    await StoreSettings.create({
      key: 'default',
      freeDeliveryThresholdPaise: 50000,
      deliveryFeePaise: 4000,
      deliveryPartnerPayoutPaise: 3000
    });

    await Admin.create({
      name: 'Dispatch Admin',
      email: 'dispatch@freshbasket.local',
      passwordHash: await hashPassword('AdminDispatch#123'),
      role: 'admin',
      isActive: true
    });

    const adminLogin = await request(app).post('/api/v1/auth/admin/login').send({
      email: 'dispatch@freshbasket.local',
      password: 'AdminDispatch#123'
    });
    adminToken = adminLogin.body.data.accessToken;

    const sendCustomerOtp = async (phone, name) => {
      let capturedOtp;
      const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async ({ otp }) => {
        capturedOtp = otp;
        return { delivered: true };
      });
      await request(app).post('/api/v1/auth/customer/otp/request').send({ phone });
      const verify = await request(app)
        .post('/api/v1/auth/customer/otp/verify')
        .send({ phone, otp: capturedOtp, name });
      spy.mockRestore();
      return verify.body.data.accessToken;
    };

    customerToken = await sendCustomerOtp('+919876500001', 'Customer One');
    customer2Token = await sendCustomerOtp('+919876500002', 'Customer Two');

    const addrRes = await request(app)
      .post('/api/v1/users/addresses')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        label: 'Home',
        recipientName: 'Customer One',
        phone: '+919876500001',
        line1: '123 Fresh Street',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        location: { lat: 12.9716, lng: 77.5946 },
        isDefault: true
      });
    addressId = addrRes.body.data.address.id;

    const category = await Category.create({
      name: 'Vegetables',
      slug: 'vegetables',
      sortOrder: 1,
      isActive: true
    });

    product = await Product.create({
      name: 'Organic Tomatoes',
      slug: 'organic-tomatoes',
      sku: 'VEG-TOM-01',
      categoryId: category._id,
      unitType: 'kg',
      unitValue: 1,
      sellingPricePaise: 10000,
      mrpPaise: 12000,
      gstRateBps: 0,
      stock: 50,
      reservedStock: 0,
      isActive: true,
      isAvailable: true
    });
  });

  async function createConfirmedOrder(qty = 1, key = `ord-${Date.now()}-${Math.random()}`) {
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: product._id.toString(), quantity: qty });

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', key)
      .send({ addressId, paymentMethod: 'COD' });

    const orderId = orderRes.body.data.order.id;

    await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CONFIRMED' });

    return orderId;
  }

  async function createAndLoginPartner(phone, name, maxActiveDeliveries = 3) {
    const createRes = await request(app)
      .post('/api/v1/admin/delivery-partners')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name,
        phone,
        password: 'PartnerPass#123',
        vehicleType: 'BIKE',
        vehicleNumber: 'KA01AB1234',
        maxActiveDeliveries,
        isVerified: true,
        isActive: true
      });
    expect(createRes.status).toBe(201);
    const partnerId = createRes.body.data.deliveryPartner.id;

    const loginRes = await request(app)
      .post('/api/v1/auth/delivery/login')
      .send({ identifier: phone, password: 'PartnerPass#123' });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.data.accessToken;

    await request(app)
      .patch('/api/v1/delivery/availability')
      .set('Authorization', `Bearer ${token}`)
      .send({ isAvailable: true });

    return { partnerId, token };
  }

  test('enforces partner capacity under concurrent assignments and prevents cross-partner order access', async () => {
    const { partnerId: p1Id, token: p1Token } = await createAndLoginPartner('+919900110001', 'Partner One', 1);
    const { token: p2Token } = await createAndLoginPartner('+919900110002', 'Partner Two', 2);

    const order1Id = await createConfirmedOrder(1, 'cap-ord-1');
    const order2Id = await createConfirmedOrder(1, 'cap-ord-2');

    // Concurrent assignment to Partner 1 (maxActiveDeliveries = 1)
    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/v1/admin/orders/${order1Id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ deliveryPartnerId: p1Id }),
      request(app)
        .post(`/api/v1/admin/orders/${order2Id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ deliveryPartnerId: p1Id })
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const p1Profile = await request(app)
      .get('/api/v1/delivery/profile')
      .set('Authorization', `Bearer ${p1Token}`);
    expect(p1Profile.body.data.deliveryPartner.activeDeliveriesCount).toBe(1);

    const assignedOrderId = res1.status === 200 ? order1Id : order2Id;

    // Partner 2 cannot access or respond to Partner 1's assigned order
    const p2Access = await request(app)
      .get(`/api/v1/delivery/orders/${assignedOrderId}`)
      .set('Authorization', `Bearer ${p2Token}`);
    expect(p2Access.status).toBe(404);

    // Partner 1 rejects assignment -> decrements activeDeliveriesCount and frees order
    const rejectRes = await request(app)
      .post(`/api/v1/delivery/orders/${assignedOrderId}/respond`)
      .set('Authorization', `Bearer ${p1Token}`)
      .send({ action: 'REJECT', reason: 'Vehicle flat tire' });
    expect(rejectRes.status).toBe(200);

    const p1AfterReject = await request(app)
      .get('/api/v1/delivery/profile')
      .set('Authorization', `Bearer ${p1Token}`);
    expect(p1AfterReject.body.data.deliveryPartner.activeDeliveriesCount).toBe(0);
  });

  test('full delivery lifecycle with HKDF/AES-GCM OTP, tracking privacy, COD COLLECTED accounting, payout snapshot & idempotency', async () => {
    const { partnerId, token: partnerToken } = await createAndLoginPartner('+919900110003', 'Partner Three', 3);
    const orderId = await createConfirmedOrder(2, 'lifecycle-ord-1');

    await request(app)
      .patch('/api/v1/delivery/location')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ lat: 12.975, lng: 77.601 });

    // Before assignment: tracking is null
    const beforeAssignCust = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(beforeAssignCust.body.data.order.tracking).toBeNull();
    expect(beforeAssignCust.body.data.order.deliveryOtp).toBeNull();

    // Assign order
    const assignRes = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ deliveryPartnerId: partnerId });
    expect(assignRes.status).toBe(200);

    // Update StoreSettings deliveryFeePaise AFTER order creation to prove order-time snapshot (4000 paise) is used
    await StoreSettings.updateOne({ key: 'default' }, { $set: { deliveryFeePaise: 9999 } });

    // Accept -> PICKED_UP -> OUT_FOR_DELIVERY
    await request(app)
      .post(`/api/v1/delivery/orders/${orderId}/respond`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ action: 'ACCEPT' });

    const pickupRes = await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ status: 'PICKED_UP' });
    expect(pickupRes.status).toBe(200);

    const ofdRes = await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ status: 'OUT_FOR_DELIVERY' });
    expect(ofdRes.status).toBe(200);

    // Partner response must NEVER contain plaintext OTP or ciphertext
    const partnerOrderView = await request(app)
      .get(`/api/v1/delivery/orders/${orderId}`)
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(partnerOrderView.status).toBe(200);
    expect(partnerOrderView.body.data.order.deliveryOtp).toBeUndefined();
    expect(partnerOrderView.body.data.order.deliveryVerification?.otpCiphertext).toBeUndefined();

    // Other customer cannot read owner's order / tracking / OTP
    const otherCustRes = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${customer2Token}`);
    expect(otherCustRes.status).toBe(404);

    // Owner retrieves tracking + decrypted OTP
    const ownerRes = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.data.order.tracking).toMatchObject({
      partnerName: 'Partner Three',
      vehicleType: 'BIKE'
    });
    const deliveryOtp = ownerRes.body.data.order.deliveryOtp;
    expect(deliveryOtp).toMatch(/^\d{6}$/);

    // OTP regeneration cooldown enforcement (within 60s -> 429)
    const regen1 = await request(app)
      .post(`/api/v1/orders/${orderId}/delivery-otp/regenerate`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(regen1.status).toBe(200);
    const regeneratedOtp = regen1.body.data.deliveryOtp;
    expect(regeneratedOtp).toMatch(/^\d{6}$/);

    const regen2 = await request(app)
      .post(`/api/v1/orders/${orderId}/delivery-otp/regenerate`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(regen2.status).toBe(429);

    // Wrong OTP fails without completing delivery
    const wrongOtpRes = await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ status: 'DELIVERED', deliveryOtp: '000000', cashCollectedConfirmed: true });
    expect(wrongOtpRes.status).toBe(401);

    // Valid regenerated OTP completes COD delivery
    const deliverRes = await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ status: 'DELIVERED', deliveryOtp: regeneratedOtp, cashCollectedConfirmed: true });
    expect(deliverRes.status).toBe(200);

    // Payment must be COLLECTED (never CAPTURED for COD)
    const payment = await Payment.findOne({ orderId });
    expect(payment.status).toBe('COLLECTED');

    // Settlement uses order-time snapshot (4000 paise) and starts as PENDING_PAYOUT
    const settlements = await DeliverySettlement.find({ orderId });
    expect(settlements).toHaveLength(1);
    expect(settlements[0].payoutAmountPaise).toBe(4000);
    expect(settlements[0].payoutStatus).toBe('PENDING_PAYOUT');

    // Duplicate delivery completion retry must not credit earnings twice
    const retryDeliver = await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ status: 'DELIVERED', deliveryOtp: regeneratedOtp, cashCollectedConfirmed: true });
    expect([200, 409]).toContain(retryDeliver.status);
    expect(await DeliverySettlement.countDocuments({ orderId })).toBe(1);

    // Tracking & OTP are no longer exposed after DELIVERED
    const afterDeliverCust = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(afterDeliverCust.body.data.order.tracking).toBeNull();
    expect(afterDeliverCust.body.data.order.deliveryOtp).toBeNull();

    // Partner earnings & COD pending deposit
    const earningsRes = await request(app)
      .get('/api/v1/delivery/earnings')
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(earningsRes.status).toBe(200);
    expect(earningsRes.body.data.earnings.earningsTotalPaise).toBe(4000);
    expect(earningsRes.body.data.earnings.pendingPayoutPaise).toBe(4000);
    expect(earningsRes.body.data.earnings.paidOutTotalPaise).toBe(0);
    expect(earningsRes.body.data.earnings.codPendingDepositPaise).toBe(24000); // 20000 + 4000 delivery
  });

  test('enforces COD deposit and delivery payout ownership, status, and exact amount safeguards', async () => {
    const { partnerId: p1Id, token: p1Token } = await createAndLoginPartner('+919900110004', 'Partner Four', 3);
    const { partnerId: p2Id } = await createAndLoginPartner('+919900110005', 'Partner Five', 3);

    const orderId = await createConfirmedOrder(1, 'safeguard-ord-1'); // total = 10000 + 4000 = 14000

    await request(app)
      .post(`/api/v1/admin/orders/${orderId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ deliveryPartnerId: p1Id });

    await request(app)
      .post(`/api/v1/delivery/orders/${orderId}/respond`)
      .set('Authorization', `Bearer ${p1Token}`)
      .send({ action: 'ACCEPT' });
    await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${p1Token}`)
      .send({ status: 'PICKED_UP' });
    await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${p1Token}`)
      .send({ status: 'OUT_FOR_DELIVERY' });

    const custOrder = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${customerToken}`);
    const otp = custOrder.body.data.order.deliveryOtp;

    await request(app)
      .patch(`/api/v1/delivery/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${p1Token}`)
      .send({ status: 'DELIVERED', deliveryOtp: otp, cashCollectedConfirmed: true });

    const codCollection = await CodCollection.findOne({ orderId });
    const settlement = await DeliverySettlement.findOne({ orderId });

    // Safeguard 1: Wrong partner on COD deposit -> 409
    const wrongPartnerDeposit = await request(app)
      .post(`/api/v1/admin/delivery-partners/${p2Id}/cod-deposits`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        amountPaise: codCollection.amountPaise,
        collectionIds: [codCollection._id.toString()],
        referenceNumber: 'DEP-WRONG-01'
      });
    expect(wrongPartnerDeposit.status).toBe(409);

    // Safeguard 1: Mismatched amount on COD deposit -> 400
    const badAmountDeposit = await request(app)
      .post(`/api/v1/admin/delivery-partners/${p1Id}/cod-deposits`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        amountPaise: codCollection.amountPaise - 100,
        collectionIds: [codCollection._id.toString()],
        referenceNumber: 'DEP-BAD-AMT-01'
      });
    expect(badAmountDeposit.status).toBe(400);

    // Valid COD deposit
    const validDeposit = await request(app)
      .post(`/api/v1/admin/delivery-partners/${p1Id}/cod-deposits`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        amountPaise: codCollection.amountPaise,
        collectionIds: [codCollection._id.toString()],
        referenceNumber: 'DEP-VALID-01',
        idempotencyKey: 'dep-idem-1'
      });
    expect(validDeposit.status).toBe(201);
    expect(validDeposit.body.data.partnerSummary.codPendingDepositPaise).toBe(0);
    expect(validDeposit.body.data.partnerSummary.codCashDepositedPaise).toBe(14000);

    // Already deposited collection rejected with new reference -> 409
    const dupDeposit = await request(app)
      .post(`/api/v1/admin/delivery-partners/${p1Id}/cod-deposits`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        amountPaise: codCollection.amountPaise,
        collectionIds: [codCollection._id.toString()],
        referenceNumber: 'DEP-VALID-02'
      });
    expect(dupDeposit.status).toBe(409);

    // Safeguard 2: Wrong partner / mismatched amount on Delivery Payout
    const wrongPartnerPayout = await request(app)
      .post(`/api/v1/admin/delivery-partners/${p2Id}/payouts`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        amountPaise: settlement.payoutAmountPaise,
        settlementIds: [settlement._id.toString()],
        payoutRef: 'PAY-WRONG-01'
      });
    expect(wrongPartnerPayout.status).toBe(409);

    const badAmountPayout = await request(app)
      .post(`/api/v1/admin/delivery-partners/${p1Id}/payouts`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        amountPaise: settlement.payoutAmountPaise + 50,
        settlementIds: [settlement._id.toString()],
        payoutRef: 'PAY-BAD-AMT-01'
      });
    expect(badAmountPayout.status).toBe(400);

    // Valid payout
    const validPayout = await request(app)
      .post(`/api/v1/admin/delivery-partners/${p1Id}/payouts`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        amountPaise: settlement.payoutAmountPaise,
        settlementIds: [settlement._id.toString()],
        payoutRef: 'PAY-VALID-01',
        method: 'UPI'
      });
    expect(validPayout.status).toBe(201);
    expect(validPayout.body.data.partnerSummary.pendingPayoutPaise).toBe(0);
    expect(validPayout.body.data.partnerSummary.paidOutTotalPaise).toBe(4000);

    // Duplicate payout on already PAID settlement -> 409
    const dupPayout = await request(app)
      .post(`/api/v1/admin/delivery-partners/${p1Id}/payouts`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        amountPaise: settlement.payoutAmountPaise,
        settlementIds: [settlement._id.toString()],
        payoutRef: 'PAY-VALID-02'
      });
    expect(dupPayout.status).toBe(409);
  });

  test('broadcast notifications maintain independent per-recipient read tracking', async () => {
    const broadcastRes = await request(app)
      .post('/api/v1/admin/notifications/broadcast')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetRole: 'customer',
        title: 'Fresh Harvest Sale',
        body: '20% off on organic produce today!'
      });
    expect(broadcastRes.status).toBe(201);
    const notifId = broadcastRes.body.data.notification.id;

    // Customer 1 marks notification read
    const readRes = await request(app)
      .patch(`/api/v1/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(readRes.status).toBe(200);

    // Customer 1 sees 0 unread; Customer 2 still sees 1 unread
    const list1 = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(list1.status).toBe(200);
    expect(list1.body.data.unreadCount).toBe(0);

    const list2 = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${customer2Token}`);
    expect(list2.status).toBe(200);
    expect(list2.body.data.unreadCount).toBe(1);
  });
});
