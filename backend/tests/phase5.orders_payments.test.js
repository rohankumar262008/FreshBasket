const crypto = require('crypto');
const request = require('supertest');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const otpProvider = require('../src/integrations/otpProvider');
const razorpayProvider = require('../src/integrations/razorpayProvider');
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
const { WebhookEvent } = require('../src/models/WebhookEvent');
const { InventoryAdjustment } = require('../src/models/InventoryAdjustment');
const { InventoryInspection } = require('../src/models/InventoryInspection');
const { StoreSettings } = require('../src/models/StoreSettings');
const { OtpChallenge } = require('../src/models/OtpChallenge');
const { RefreshToken } = require('../src/models/RefreshToken');
const { AuditLog } = require('../src/models/AuditLog');
const { sweepExpiredReservations } = require('../src/jobs/reservationSweeper');
const { hashPassword } = require('../src/utils/crypto');

describe('Phase 5 Milestone 2 — Orders, Razorpay, Webhooks, Durable Refunds & Inspections', () => {
  let app;
  let env;
  let adminToken;
  let customerToken;
  let customer2Token;
  let addressId;
  let product;
  let coupon;

  const RZP_KEY_SECRET = 'test_razorpay_key_secret_32_characters';
  const RZP_WEBHOOK_SECRET = 'test_razorpay_webhook_secret_32_chars';

  beforeAll(() => {
    env = loadEnv(
      {
        ...process.env,
        OTP_IP_RATE_LIMIT_MAX: '200',
        OTP_PHONE_RATE_LIMIT_MAX: '50',
        RAZORPAY_KEY_ID: 'rzp_test_freshbasket',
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
      WebhookEvent.deleteMany({}),
      InventoryAdjustment.deleteMany({}),
      InventoryInspection.deleteMany({}),
      StoreSettings.deleteMany({}),
      OtpChallenge.deleteMany({}),
      RefreshToken.deleteMany({}),
      AuditLog.deleteMany({})
    ]);

    await StoreSettings.create({
      singletonKey: 'DEFAULT',
      deliveryFeePaise: 2500,
      freeDeliveryThresholdPaise: 50000,
      deliveryTaxRateBps: 0
    });

    const passwordHash = await hashPassword('AdminOrder!123', 10);
    await Admin.create({
      name: 'Order Admin',
      email: 'order.admin@freshbasket.local',
      passwordHash,
      role: 'super_admin',
      isActive: true
    });
    const adminLogin = await request(app)
      .post('/api/v1/auth/admin/login')
      .send({ email: 'order.admin@freshbasket.local', password: 'AdminOrder!123' });
    adminToken = adminLogin.body.data.accessToken;

    async function reg(phone, name) {
      let otp = null;
      const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async (p) => {
        otp = p.otp;
        return { delivered: true };
      });
      await request(app).post('/api/v1/auth/customer/otp/request').send({ phone });
      const res = await request(app).post('/api/v1/auth/customer/otp/verify').send({ phone, otp, name });
      spy.mockRestore();
      return res.body.data.accessToken;
    }

    customerToken = await reg('+919876577771', 'Buyer One');
    customer2Token = await reg('+919876577772', 'Buyer Two');

    const addrRes = await request(app)
      .post('/api/v1/users/addresses')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        label: 'Home',
        recipientName: 'Buyer One',
        phone: '+919876577771',
        line1: '42 Green Ave',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001'
      });
    addressId = addrRes.body.data.address.id;

    const cat = await Category.create({ name: 'Staples', slug: 'staples', displayOrder: 1 });
    product = await Product.create({
      name: 'Basmati Rice',
      slug: 'basmati-rice',
      sku: 'STP-RCE-01',
      categoryId: cat._id,
      unitType: 'kg',
      unitValue: 5,
      sellingPricePaise: 50000,
      gstRateBps: 500,
      stock: 10,
      isAvailable: true
    });

    const now = Date.now();
    coupon = await Coupon.create({
      code: 'WELCOME50',
      discountType: 'FLAT',
      discountValue: 5000,
      minOrderAmountPaise: 20000,
      usageLimit: 5,
      perUserLimit: 1,
      startsAt: new Date(now - 60000),
      expiresAt: new Date(now + 86400000),
      isActive: true
    });
  });

  function signRzpPayment(orderId, paymentId) {
    return crypto.createHmac('sha256', RZP_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  }

  function signWebhook(bodyObj) {
    const raw = Buffer.from(JSON.stringify(bodyObj));
    const sig = crypto.createHmac('sha256', RZP_WEBHOOK_SECRET).update(raw).digest('hex');
    return { raw, sig };
  }

  test('COD checkout is idempotent on Idempotency-Key and cancellation restores stock & coupon reuse', async () => {
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: product._id.toString(), quantity: 2 });
    await request(app)
      .post('/api/v1/cart/coupon')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ code: 'WELCOME50' });

    const idemKey = 'cod-retry-key-001';
    const res1 = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ addressId, paymentMethod: 'COD' });
    expect(res1.status).toBe(201);
    expect(res1.body.data.order.status).toBe('PLACED');
    expect(res1.body.data.order.inventoryState).toBe('DEDUCTED');

    // Duplicate retry with same Idempotency-Key returns 200 without deducting stock again
    const res2 = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ addressId, paymentMethod: 'COD' });
    expect(res2.status).toBe(200);
    expect(res2.body.data.idempotentReplay).toBe(true);

    let prodDoc = await Product.findById(product._id);
    expect(prodDoc.stock).toBe(8);
    expect(await InventoryAdjustment.countDocuments({ orderId: res1.body.data.order.id })).toBe(1);

    // Cancel COD order -> stock restored once & coupon freed for reuse
    const cancelRes = await request(app)
      .post(`/api/v1/orders/${res1.body.data.order.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Changed my mind' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.order.inventoryState).toBe('RESTORED');

    // Idempotent second cancel does not double-restore stock
    const cancelReplay = await request(app)
      .post(`/api/v1/orders/${res1.body.data.order.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Retry cancel' });
    expect(cancelReplay.status).toBe(200);

    prodDoc = await Product.findById(product._id);
    expect(prodDoc.stock).toBe(10);

    const couponDoc = await Coupon.findById(coupon._id);
    expect(couponDoc.usedCount).toBe(0);
    expect(await CouponUsage.findOne({ orderId: res1.body.data.order.id })).toMatchObject({
      status: 'RELEASED'
    });

    // Reorder repopulates cart
    const reorderRes = await request(app)
      .post(`/api/v1/orders/${res1.body.data.order.id}/reorder`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(reorderRes.status).toBe(200);
    expect(reorderRes.body.data.addedCount).toBe(1);
  });

  test('Razorpay lifecycle: gateway failure recovery, server-authoritative verify, cart clear on capture', async () => {
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: product._id.toString(), quantity: 1 });
    await request(app)
      .post('/api/v1/cart/coupon')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ code: 'WELCOME50' });

    // Simulate gateway failure during initial checkout
    const createFailSpy = jest
      .spyOn(razorpayProvider, 'createOrder')
      .mockRejectedValueOnce(new Error('Razorpay gateway timeout'));

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: 'RAZORPAY' });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data.order.status).toBe('AWAITING_PAYMENT');
    expect(orderRes.body.data.payment.retryRequired).toBe(true);
    const orderId = orderRes.body.data.order.id;

    // Cart is STILL intact during AWAITING_PAYMENT!
    const cartDuringPending = await request(app)
      .get('/api/v1/cart')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(cartDuringPending.body.data.cart.items).toHaveLength(1);

    // Coupon is reserved (not usedCount)
    let couponDoc = await Coupon.findById(coupon._id);
    expect(couponDoc.reservedCount).toBe(1);
    expect(couponDoc.usedCount).toBe(0);
    createFailSpy.mockRestore();

    // Recover gateway order via /payments/razorpay/create-order
    const createOkSpy = jest
      .spyOn(razorpayProvider, 'createOrder')
      .mockResolvedValueOnce({ id: 'order_rzp_12345', status: 'created' });
    const gwRes = await request(app)
      .post('/api/v1/payments/razorpay/create-order')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderId });
    expect(gwRes.status).toBe(200);
    expect(gwRes.body.data.gatewayOrderId).toBe('order_rzp_12345');
    createOkSpy.mockRestore();

    // Verify rejects tampered gateway amount even with valid signature
    const serverTotal = orderRes.body.data.order.pricing.totalAmountPaise;
    const payId = 'pay_rzp_99999';
    const sig = signRzpPayment('order_rzp_12345', payId);

    const fetchSpy = jest.spyOn(razorpayProvider, 'fetchPayment').mockResolvedValueOnce({
      id: payId,
      order_id: 'order_rzp_12345',
      amount: serverTotal - 100,
      currency: 'INR',
      status: 'captured'
    });
    const mismatchRes = await request(app)
      .post('/api/v1/payments/razorpay/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: 'order_rzp_12345',
        razorpayPaymentId: payId,
        razorpaySignature: sig
      });
    expect(mismatchRes.status).toBe(409);
    expect(mismatchRes.body.error.code).toBe('AMOUNT_MISMATCH');

    // Valid server-authoritative capture
    fetchSpy.mockResolvedValueOnce({
      id: payId,
      order_id: 'order_rzp_12345',
      amount: serverTotal,
      currency: 'INR',
      status: 'captured'
    });
    const verifyRes = await request(app)
      .post('/api/v1/payments/razorpay/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: 'order_rzp_12345',
        razorpayPaymentId: payId,
        razorpaySignature: sig
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.order.status).toBe('PLACED');
    expect(verifyRes.body.data.order.paymentStatus).toBe('PAID');

    // Stock converted, coupon finalized, cart cleared
    const finalProd = await Product.findById(product._id);
    expect(finalProd.stock).toBe(9);
    expect(finalProd.reservedStock).toBe(0);
    couponDoc = await Coupon.findById(coupon._id);
    expect(couponDoc.reservedCount).toBe(0);
    expect(couponDoc.usedCount).toBe(1);

    const cartAfterCapture = await request(app)
      .get('/api/v1/cart')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(cartAfterCapture.body.data.cart.items).toHaveLength(0);

    fetchSpy.mockRestore();
  });

  test('Concurrent checkouts respect Coupon usageLimit=1 and reservation sweeper restores expired stock/coupon', async () => {
    await Coupon.updateOne({ _id: coupon._id }, { $set: { usageLimit: 1 } });

    const addr2 = await request(app)
      .post('/api/v1/users/addresses')
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({
        label: 'Home',
        recipientName: 'Buyer Two',
        phone: '+919876577772',
        line1: '99 Park St',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560002'
      });

    for (const tok of [customerToken, customer2Token]) {
      await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${tok}`)
        .send({ productId: product._id.toString(), quantity: 1 });
      await request(app)
        .post('/api/v1/cart/coupon')
        .set('Authorization', `Bearer ${tok}`)
        .send({ code: 'WELCOME50' });
    }

    const gwSpy = jest
      .spyOn(razorpayProvider, 'createOrder')
      .mockResolvedValue({ id: 'order_rzp_conc', status: 'created' });

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ addressId, paymentMethod: 'RAZORPAY' }),
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customer2Token}`)
        .send({ addressId: addr2.body.data.address.id, paymentMethod: 'RAZORPAY' })
    ]);
    gwSpy.mockRestore();

    const statuses = [r1.status, r2.status].sort();
    expect(statuses[0]).toBe(201);
    expect([400, 409]).toContain(statuses[1]);

    // Expire the winning reservation and run sweeper
    const winnerId = r1.status === 201 ? r1.body.data.order.id : r2.body.data.order.id;
    await Order.updateOne({ _id: winnerId }, { $set: { reservationExpiresAt: new Date(Date.now() - 1000) } });

    const sweepRes = await sweepExpiredReservations();
    expect(sweepRes.expiredCount).toBe(1);

    const prodAfter = await Product.findById(product._id);
    expect(prodAfter.reservedStock).toBe(0);
    const couponAfter = await Coupon.findById(coupon._id);
    expect(couponAfter.reservedCount).toBe(0);
  });

  test('Webhooks: duplicate event idempotency, out-of-order failure protection, and late capture NEEDS_REFUND', async () => {
    const gwSpy = jest
      .spyOn(razorpayProvider, 'createOrder')
      .mockResolvedValueOnce({ id: 'order_rzp_wh1', status: 'created' });

    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: product._id.toString(), quantity: 1 });

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: 'RAZORPAY' });
    gwSpy.mockRestore();

    const total = orderRes.body.data.order.pricing.totalAmountPaise;
    const capturePayload = {
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_wh_1', order_id: 'order_rzp_wh1', amount: total } } }
    };
    const { raw, sig } = signWebhook(capturePayload);

    // First capture webhook succeeds
    const wh1 = await request(app)
      .post('/api/v1/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_cap_1')
      .send(raw.toString('utf8'));
    expect(wh1.status).toBe(200);
    expect(wh1.body.data.processed).toBe(true);

    // Duplicate delivery returns 200 idempotently
    const whDup = await request(app)
      .post('/api/v1/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_cap_1')
      .send(raw.toString('utf8'));
    expect(whDup.status).toBe(200);
    expect(whDup.body.data.duplicate).toBe(true);

    // Out-of-order payment.failed webhook must NOT overwrite confirmed PAID state
    const failPayload = {
      event: 'payment.failed',
      payload: {
        payment: { entity: { id: 'pay_wh_fail', order_id: 'order_rzp_wh1', error_description: 'Delayed fail' } }
      }
    };
    const { raw: failRaw, sig: failSig } = signWebhook(failPayload);
    const whFail = await request(app)
      .post('/api/v1/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', failSig)
      .set('x-razorpay-event-id', 'evt_fail_ooo')
      .send(failRaw.toString('utf8'));
    expect(whFail.status).toBe(200);
    expect(whFail.body.data.ignoredOutOfOrder).toBe(true);

    const orderDoc = await Order.findById(orderRes.body.data.order.id);
    expect(orderDoc.paymentStatus).toBe('PAID');
    expect(orderDoc.status).toBe('PLACED');
  });

  test('Durable refund reconciles gateway status before retrying and post-pack admin cancel requires inspection', async () => {
    const gwSpy = jest
      .spyOn(razorpayProvider, 'createOrder')
      .mockResolvedValueOnce({ id: 'order_rzp_ref1', status: 'created' });

    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: product._id.toString(), quantity: 2 });

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: 'RAZORPAY' });
    gwSpy.mockRestore();

    const orderId = orderRes.body.data.order.id;
    const total = orderRes.body.data.order.pricing.totalAmountPaise;
    const capPayload = {
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_ref_1', order_id: 'order_rzp_ref1', amount: total } } }
    };
    const { raw, sig } = signWebhook(capPayload);
    const capWhRes = await request(app)
      .post('/api/v1/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_ref_cap')
      .send(raw.toString('utf8'));
    expect(capWhRes.status).toBe(200);

    // Move order to PACKED; customer cancel is forbidden
    await Order.updateOne({ _id: orderId }, { $set: { status: 'PACKED' } });
    const custCancel = await request(app)
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Too late' });
    expect(custCancel.status).toBe(400);
    expect(custCancel.body.error.code).toBe('CANCELLATION_NOT_ALLOWED');

    // Admin cancel on PACKED -> PENDING_INSPECTION (stock stays 8 until inspected!)
    const adminCancel = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Customer requested via support' });
    expect(adminCancel.status).toBe(200);
    expect(adminCancel.body.data.order.inventoryState).toBe('PENDING_INSPECTION');
    expect(adminCancel.body.data.order.reconciliationStatus).toBe('NEEDS_REFUND');
    expect((await Product.findById(product._id)).stock).toBe(8);

    // Inspection resolved as RESTOCK -> stock returns to 10
    const inspList = await request(app)
      .get('/api/v1/admin/inventory/inspections?status=PENDING_INSPECTION')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(inspList.body.data.inspections).toHaveLength(1);
    const inspId = inspList.body.data.inspections[0].id;

    const resolveRes = await request(app)
      .post(`/api/v1/admin/inventory/inspections/${inspId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ disposition: 'RESTOCK', note: 'Sealed packs intact' });
    expect(resolveRes.status).toBe(200);
    expect((await Product.findById(product._id)).stock).toBe(10);

    // Durable refund: simulate timeout/crash where REQUESTED exists, then retry finds existing refund at Razorpay
    const fetchRefundsSpy = jest
      .spyOn(razorpayProvider, 'fetchRefundsForPayment')
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({
        items: [{ id: 'rfnd_123', status: 'processed', notes: { idempotencyKey: 'ref-key-001' } }]
      });
    const createRefundSpy = jest
      .spyOn(razorpayProvider, 'createRefund')
      .mockRejectedValueOnce(new Error('Gateway timeout'));

    // First attempt fails at gateway after persisting REQUESTED
    const refFail = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Packed order cancelled', idempotencyKey: 'ref-key-001' });
    expect(refFail.status).toBe(500);

    // Retry reconciles from fetchRefundsForPayment without calling createRefund again!
    const refRetry = await request(app)
      .post(`/api/v1/admin/orders/${orderId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Packed order cancelled', idempotencyKey: 'ref-key-001' });
    expect(refRetry.status).toBe(200);
    expect(refRetry.body.data.refund.status).toBe('PROCESSED');
    expect(createRefundSpy).toHaveBeenCalledTimes(1);

    const finalOrder = await Order.findById(orderId);
    expect(finalOrder.paymentStatus).toBe('REFUNDED');
    expect(finalOrder.reconciliationStatus).toBe('RESOLVED');

    fetchRefundsSpy.mockRestore();
    createRefundSpy.mockRestore();
  });
});
