const request = require('supertest');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const otpProvider = require('../src/integrations/otpProvider');
const { Admin } = require('../src/models/Admin');
const { User } = require('../src/models/User');
const { Category } = require('../src/models/Category');
const { Product } = require('../src/models/Product');
const { Order } = require('../src/models/Order');
const { Payment } = require('../src/models/Payment');
const { RefreshToken } = require('../src/models/RefreshToken');
const { AuditLog } = require('../src/models/AuditLog');
const { OtpChallenge } = require('../src/models/OtpChallenge');
const { hashPassword } = require('../src/utils/crypto');

describe('Phase 7 — Admin Dashboard Accuracy, Customer Deactivation & Read-Only Audit Logs', () => {
  let app;
  let env;
  let adminToken;
  let customerToken;
  let customerRefreshToken;
  let customerId;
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
      Category.deleteMany({}),
      Product.deleteMany({}),
      Order.deleteMany({}),
      Payment.deleteMany({}),
      RefreshToken.deleteMany({}),
      AuditLog.deleteMany({}),
      OtpChallenge.deleteMany({})
    ]);

    await Admin.create({
      name: 'Overview Admin',
      email: 'overview@freshbasket.local',
      passwordHash: await hashPassword('AdminOverview#123'),
      role: 'admin',
      isActive: true
    });

    const adminLogin = await request(app).post('/api/v1/auth/admin/login').send({
      email: 'overview@freshbasket.local',
      password: 'AdminOverview#123'
    });
    adminToken = adminLogin.body.data.accessToken;

    let otp;
    const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async (p) => {
      otp = p.otp;
      return { delivered: true };
    });
    await request(app).post('/api/v1/auth/customer/otp/request').send({ phone: '+919876540001' });
    const verifyRes = await request(app).post('/api/v1/auth/customer/otp/verify').send({
      phone: '+919876540001',
      otp,
      name: 'Asha Sharma'
    });
    spy.mockRestore();

    customerToken = verifyRes.body.data.accessToken;
    customerRefreshToken = verifyRes.body.data.refreshToken;
    customerId = verifyRes.body.data.user.id;

    const category = await Category.create({
      name: 'Dairy',
      slug: 'dairy',
      displayOrder: 1,
      isActive: true
    });

    product = await Product.create({
      name: 'Farm Fresh Milk',
      slug: 'farm-fresh-milk',
      sku: 'DRY-MILK-01',
      categoryId: category._id,
      unitType: 'litre',
      unitValue: 1,
      sellingPricePaise: 6000,
      mrpPaise: 6500,
      stock: 4,
      reservedStock: 0,
      lowStockThreshold: 5,
      isActive: true,
      isAvailable: true
    });
  });

  test('dashboard computes grossSales, refunds, netRevenue from eligible payments in Asia/Kolkata without duplication', async () => {
    // Create a multi-item order so we verify Payment aggregation never duplicates across items
    const order1 = await Order.create({
      orderNumber: 'FB-20261209-DASH01',
      userId: customerId,
      items: [
        {
          productId: product._id,
          nameSnapshot: 'Item A',
          skuSnapshot: 'SKU-A',
          unitSnapshot: '1 litre',
          unitPricePaise: 6000,
          quantity: 2,
          lineTotalPaise: 12000,
          taxableAmountPaise: 12000
        },
        {
          productId: product._id,
          nameSnapshot: 'Item B',
          skuSnapshot: 'SKU-B',
          unitSnapshot: '1 litre',
          unitPricePaise: 6000,
          quantity: 1,
          lineTotalPaise: 6000,
          taxableAmountPaise: 6000
        }
      ],
      shippingAddressSnapshot: {
        label: 'Home',
        recipientName: 'Asha Sharma',
        phone: '+919876540001',
        line1: '10 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001'
      },
      pricing: {
        subtotalPaise: 18000,
        discountPaise: 0,
        discountedSubtotalPaise: 18000,
        deliveryFeePaise: 0,
        taxPaise: 0,
        totalAmountPaise: 18000
      },
      paymentMethod: 'RAZORPAY',
      paymentStatus: 'PAID',
      status: 'PLACED'
    });

    const order2 = await Order.create({
      orderNumber: 'FB-20261209-DASH02',
      userId: customerId,
      items: [
        {
          productId: product._id,
          nameSnapshot: 'Item A',
          skuSnapshot: 'SKU-A',
          unitSnapshot: '1 litre',
          unitPricePaise: 6000,
          quantity: 1,
          lineTotalPaise: 6000,
          taxableAmountPaise: 6000
        }
      ],
      shippingAddressSnapshot: {
        label: 'Home',
        recipientName: 'Asha Sharma',
        phone: '+919876540001',
        line1: '10 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001'
      },
      pricing: {
        subtotalPaise: 6000,
        discountPaise: 0,
        discountedSubtotalPaise: 6000,
        deliveryFeePaise: 0,
        taxPaise: 0,
        totalAmountPaise: 6000
      },
      paymentMethod: 'COD',
      paymentStatus: 'PAID',
      status: 'DELIVERED'
    });

    await Payment.create([
      {
        orderId: order1._id,
        userId: customerId,
        method: 'RAZORPAY',
        amountPaise: 18000,
        status: 'CAPTURED',
        refundedAmountPaise: 3000
      },
      {
        orderId: order2._id,
        userId: customerId,
        method: 'COD',
        amountPaise: 6000,
        status: 'COLLECTED',
        refundedAmountPaise: 0
      },
      {
        orderId: order2._id,
        userId: customerId,
        method: 'RAZORPAY',
        amountPaise: 99000,
        status: 'FAILED',
        refundedAmountPaise: 0
      },
      {
        orderId: order1._id,
        userId: customerId,
        method: 'RAZORPAY',
        amountPaise: 50000,
        status: 'CREATED',
        refundedAmountPaise: 0
      }
    ]);

    // Non-admin blocked
    const forbidden = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(forbidden.status).toBe(403);

    const res = await request(app)
      .get('/api/v1/admin/dashboard?days=7')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.reportingTimezone).toBe('Asia/Kolkata');
    expect(res.body.data.dailySales).toHaveLength(7);
    expect(res.body.data.kpis.grossSalesPaise).toBe(24000);
    expect(res.body.data.kpis.refundsTotalPaise).toBe(3000);
    expect(res.body.data.kpis.netRevenuePaise).toBe(21000);
    expect(res.body.data.kpis.lowStockProductsCount).toBe(1);
    expect(res.body.data.kpis.totalOrders).toBe(2);
    expect(res.body.data.kpis.pendingOrders).toBe(1);
  });

  test('customer deactivation revokes sessions, preserves orders, and writes sanitized read-only AuditLog', async () => {
    const activeOrder = await Order.create({
      orderNumber: 'FB-20261209-CUST01',
      userId: customerId,
      items: [
        {
          productId: product._id,
          nameSnapshot: 'Farm Fresh Milk',
          skuSnapshot: 'DRY-MILK-01',
          unitSnapshot: '1 litre',
          unitPricePaise: 6000,
          quantity: 1,
          lineTotalPaise: 6000,
          taxableAmountPaise: 6000
        }
      ],
      shippingAddressSnapshot: {
        label: 'Home',
        recipientName: 'Asha Sharma',
        phone: '+919876540001',
        line1: '10 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001'
      },
      pricing: {
        subtotalPaise: 6000,
        discountPaise: 0,
        discountedSubtotalPaise: 6000,
        deliveryFeePaise: 0,
        taxPaise: 0,
        totalAmountPaise: 6000
      },
      paymentMethod: 'COD',
      paymentStatus: 'PENDING',
      status: 'PLACED'
    });

    const listRes = await request(app)
      .get('/api/v1/admin/customers?search=Asha')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.customers).toHaveLength(1);
    expect(listRes.body.data.customers[0].orderCount).toBe(1);
    expect(listRes.body.data.customers[0].totalSpentPaise).toBe(6000);

    const deactivateRes = await request(app)
      .patch(`/api/v1/admin/customers/${customerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, reason: 'Suspicious abuse' });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.data.customer.isActive).toBe(false);
    expect(deactivateRes.body.data.revokedSessionsCount).toBeGreaterThanOrEqual(1);

    // Existing refresh token revoked -> refresh fails
    const refreshAfter = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: customerRefreshToken });
    expect(refreshAfter.status).toBe(401);

    // Existing access token rejected on protected customer routes
    const profileAfter = await request(app)
      .get('/api/v1/users/profile')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(profileAfter.status).toBe(401);

    // Existing order is preserved (not auto-cancelled)
    const preservedOrder = await Order.findById(activeOrder._id);
    expect(preservedOrder.status).toBe('PLACED');

    // AuditLog is readable by admin and read-only
    const auditRes = await request(app)
      .get('/api/v1/admin/audit-logs?action=CUSTOMER_DEACTIVATED')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.logs).toHaveLength(1);
    expect(auditRes.body.data.logs[0].afterState.isActive).toBe(false);

    const writeAuditAttempt = await request(app)
      .post('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'FAKE' });
    expect(writeAuditAttempt.status).toBe(404);
  });
});
