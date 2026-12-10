const request = require('supertest');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const otpProvider = require('../src/integrations/otpProvider');
const { Admin } = require('../src/models/Admin');
const { User } = require('../src/models/User');
const { Category } = require('../src/models/Category');
const { Product } = require('../src/models/Product');
const { Cart } = require('../src/models/Cart');
const { Coupon } = require('../src/models/Coupon');
const { StoreSettings } = require('../src/models/StoreSettings');
const { OtpChallenge } = require('../src/models/OtpChallenge');
const { RefreshToken } = require('../src/models/RefreshToken');
const { hashPassword } = require('../src/utils/crypto');
const { allocateDiscountProportionally } = require('../src/services/pricing.service');

describe('Phase 5 Milestone 1 — Cart, Coupons & Mixed-GST Integer-Paise Pricing', () => {
  let app;
  let adminToken;
  let customerToken;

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
      Admin.deleteMany({}),
      User.deleteMany({}),
      Category.deleteMany({}),
      Product.deleteMany({}),
      Cart.deleteMany({}),
      Coupon.deleteMany({}),
      StoreSettings.deleteMany({}),
      OtpChallenge.deleteMany({}),
      RefreshToken.deleteMany({})
    ]);

    await StoreSettings.create({
      singletonKey: 'DEFAULT',
      deliveryFeePaise: 3000,
      freeDeliveryThresholdPaise: 50000,
      deliveryTaxRateBps: 1800
    });

    const passwordHash = await hashPassword('AdminCart!123', 10);
    await Admin.create({
      name: 'Cart Admin',
      email: 'cart.admin@freshbasket.local',
      passwordHash,
      role: 'super_admin',
      isActive: true
    });
    const adminLogin = await request(app)
      .post('/api/v1/auth/admin/login')
      .send({ email: 'cart.admin@freshbasket.local', password: 'AdminCart!123' });
    adminToken = adminLogin.body.data.accessToken;

    let capturedOtp = null;
    const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: true, channel: 'console' };
    });
    await request(app).post('/api/v1/auth/customer/otp/request').send({ phone: '+919876588881' });
    const custRes = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone: '+919876588881', otp: capturedOtp, name: 'Cart Shopper' });
    customerToken = custRes.body.data.accessToken;
    spy.mockRestore();
  });

  test('allocateDiscountProportionally distributes odd paise exactly without rounding drift', () => {
    const shares = allocateDiscountProportionally([1000, 1000, 1000], 100);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
    expect(shares).toEqual([34, 33, 33]);
  });

  test('Cart CRUD, mixed-GST calculation, coupon application, and delivery threshold work accurately', async () => {
    const cat = await Category.create({ name: 'Groceries', slug: 'groceries', displayOrder: 1 });

    // 0% GST fresh apples: 20000 paise (₹200)
    const apples = await Product.create({
      name: 'Fresh Apples',
      slug: 'fresh-apples',
      sku: 'FRT-APP-01',
      categoryId: cat._id,
      unitType: 'kg',
      unitValue: 1,
      sellingPricePaise: 20000,
      gstRateBps: 0,
      stock: 5,
      isAvailable: true
    });

    // 18% GST packaged juice: 30000 paise (₹300)
    const juice = await Product.create({
      name: 'Cold Pressed Juice',
      slug: 'cold-pressed-juice',
      sku: 'BEV-JUI-01',
      categoryId: cat._id,
      unitType: 'litre',
      unitValue: 1,
      sellingPricePaise: 30000,
      gstRateBps: 1800,
      stock: 10,
      isAvailable: true
    });

    // Admin creates 10% coupon (max discount ₹100 = 10000 paise)
    const now = Date.now();
    const couponRes = await request(app)
      .post('/api/v1/admin/coupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SAVE10',
        discountType: 'PERCENTAGE',
        discountValue: 10,
        maxDiscountAmountPaise: 10000,
        minOrderAmountPaise: 40000,
        usageLimit: 10,
        perUserLimit: 1,
        startsAt: new Date(now - 60000).toISOString(),
        expiresAt: new Date(now + 86400000).toISOString()
      });
    expect(couponRes.status).toBe(201);

    // Exceeding available stock fails
    const overStock = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: apples._id.toString(), quantity: 6 });
    expect(overStock.status).toBe(409);

    // Add 1 apples (20000) + 1 juice (30000) => subtotal 50000
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: apples._id.toString(), quantity: 1 });
    const cartRes = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: juice._id.toString(), quantity: 1 });

    // Before coupon: discountedSubtotal = 50000 >= threshold 50000 -> free delivery!
    expect(cartRes.body.data.cart.pricing).toEqual({
      subtotalPaise: 50000,
      discountPaise: 0,
      discountedSubtotalPaise: 50000,
      deliveryFeePaise: 0,
      deliveryTaxPaise: 0,
      itemTaxPaise: 5400, // 18% of 30000
      taxPaise: 5400,
      totalAmountPaise: 55400
    });

    // Apply SAVE10: 10% of 50000 = 5000 -> discountedSubtotal = 45000 (< 50000 -> delivery fee 3000 + 18% delivery tax 540)
    // Proportional discount shares: apples gets 2000 (taxable 18000 * 0% = 0), juice gets 3000 (taxable 27000 * 18% = 4860)
    const afterCoupon = await request(app)
      .post('/api/v1/cart/coupon')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ code: 'save10' });

    expect(afterCoupon.status).toBe(200);
    expect(afterCoupon.body.data.cart.couponCode).toBe('SAVE10');
    expect(afterCoupon.body.data.cart.pricing).toEqual({
      subtotalPaise: 50000,
      discountPaise: 5000,
      discountedSubtotalPaise: 45000,
      deliveryFeePaise: 3000,
      deliveryTaxPaise: 540,
      itemTaxPaise: 4860,
      taxPaise: 5400,
      totalAmountPaise: 53400
    });

    // Available coupons list
    const availRes = await request(app)
      .get('/api/v1/coupons/available')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(availRes.status).toBe(200);
    expect(availRes.body.data.coupons).toHaveLength(1);
  });
});
