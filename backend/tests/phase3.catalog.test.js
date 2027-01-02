const request = require('supertest');
const { loadEnv } = require('../src/config/env');
const { createApp } = require('../src/app');
const otpProvider = require('../src/integrations/otpProvider');
const { Admin } = require('../src/models/Admin');
const { User } = require('../src/models/User');
const { Category } = require('../src/models/Category');
const { Product } = require('../src/models/Product');
const { InventoryAdjustment } = require('../src/models/InventoryAdjustment');
const { AuditLog } = require('../src/models/AuditLog');
const { OtpChallenge } = require('../src/models/OtpChallenge');
const { RefreshToken } = require('../src/models/RefreshToken');
const { hashPassword } = require('../src/utils/crypto');
const { seedCoreCategories } = require('../src/seeds/seedCatalog');

describe('Phase 3 — Categories, Products, Search/Filter, Inventory & Authorization', () => {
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
      InventoryAdjustment.deleteMany({}),
      AuditLog.deleteMany({}),
      OtpChallenge.deleteMany({}),
      RefreshToken.deleteMany({})
    ]);

    const passwordHash = await hashPassword('AdminCatalog!123', 10);
    await Admin.create({
      name: 'Catalog Admin',
      email: 'catalog.admin@freshbasket.local',
      passwordHash,
      role: 'super_admin',
      isActive: true
    });

    const adminLogin = await request(app)
      .post('/api/v1/auth/admin/login')
      .send({ email: 'catalog.admin@freshbasket.local', password: 'AdminCatalog!123' });
    adminToken = adminLogin.body.data.accessToken;

    let capturedOtp = null;
    const spy = jest.spyOn(otpProvider, 'sendOtp').mockImplementation(async ({ otp }) => {
      capturedOtp = otp;
      return { delivered: true, channel: 'console' };
    });
    await request(app).post('/api/v1/auth/customer/otp/request').send({ phone: '+919876599999' });
    const custRes = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ phone: '+919876599999', otp: capturedOtp, name: 'Shopper' });
    customerToken = custRes.body.data.accessToken;
    spy.mockRestore();
  });

  test('Admin-only authorization blocks public & customer mutations and ignores client-supplied roles', async () => {
    const unauthCat = await request(app)
      .post('/api/v1/categories')
      .send({ name: 'Fruits', role: 'admin' });
    expect(unauthCat.status).toBe(401);

    const custCat = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ name: 'Fruits', role: 'admin' });
    expect(custCat.status).toBe(403);
    expect(custCat.body.error.code).toBe('FORBIDDEN');

    const custInv = await request(app)
      .get('/api/v1/inventory')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(custInv.status).toBe(403);
  });

  test('Category CRUD, subcategories, ordering, duplicate slug prevention, and deactivation', async () => {
    const parentRes = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Fruits',
        slug: 'fruits',
        description: 'Fresh fruits',
        image: { url: 'https://cdn.example.com/fruits.jpg', publicId: 'cat_fruits' },
        displayOrder: 2
      });
    expect(parentRes.status).toBe(201);
    const parentId = parentRes.body.data.category.id;

    // Duplicate slug rejected
    const dupRes = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Fresh Fruits', slug: 'fruits' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_SLUG');

    // Subcategory creation
    const subRes = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Citrus Fruits',
        parentId,
        displayOrder: 1
      });
    expect(subRes.status).toBe(201);
    expect(subRes.body.data.category.parentId).toBe(parentId);
    expect(subRes.body.data.category.slug).toBe('citrus-fruits');

    // Public getByIdOrSlug includes active subcategories
    const detailRes = await request(app).get('/api/v1/categories/fruits');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.category.subcategories).toHaveLength(1);

    // Deactivate subcategory hides it from public list
    const deactRes = await request(app)
      .patch(`/api/v1/categories/${subRes.body.data.category.id}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deactRes.status).toBe(200);
    expect(deactRes.body.data.category.isActive).toBe(false);

    // Customer passing ?includeInactive=true still only sees active categories
    const pubList = await request(app)
      .get('/api/v1/categories?includeInactive=true')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(pubList.status).toBe(200);
    expect(pubList.body.data.categories).toHaveLength(1);
    expect(pubList.body.data.categories[0].image).toEqual({
      url: 'https://cdn.example.com/fruits.jpg',
      publicId: 'cat_fruits'
    });

    // Updating without image retains existing image
    const retainRes = await request(app)
      .patch(`/api/v1/categories/${parentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ displayOrder: 4 });
    expect(retainRes.status).toBe(200);
    expect(retainRes.body.data.category.image).toEqual({
      url: 'https://cdn.example.com/fruits.jpg',
      publicId: 'cat_fruits'
    });

    // Updating with new image replaces it
    const replaceRes = await request(app)
      .patch(`/api/v1/categories/${parentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        image: { url: 'https://cdn.example.com/fruits-v2.jpg', publicId: 'cat_fruits_v2' }
      });
    expect(replaceRes.status).toBe(200);
    expect(replaceRes.body.data.category.image).toEqual({
      url: 'https://cdn.example.com/fruits-v2.jpg',
      publicId: 'cat_fruits_v2'
    });

    // Explicit image removal clears image safely
    const clearRes = await request(app)
      .patch(`/api/v1/categories/${parentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ image: null });
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.category.image).toEqual({ url: '', publicId: '' });
  });

  test('Product CRUD, integer-paise discount validation, search (name/SKU), filter, sort & pagination', async () => {
    const cat = await Category.create({ name: 'Vegetables', slug: 'vegetables', displayOrder: 1 });
    const sub = await Category.create({
      name: 'Leafy Greens',
      slug: 'leafy-greens',
      parentId: cat._id,
      displayOrder: 1
    });

    // Reject MRP < sellingPricePaise
    const badPrice = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Spinach',
        sku: 'VEG-SPIN-01',
        categoryId: cat._id.toString(),
        unitType: 'gram',
        unitValue: 250,
        sellingPricePaise: 5000,
        mrpPaise: 4000,
        stock: 10
      });
    expect(badPrice.status).toBe(400);
    expect(badPrice.body.error.code).toBe('VALIDATION_ERROR');

    // Create 3 products
    const p1 = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Organic Spinach',
        sku: 'VEG-SPIN-01',
        barcode: '8901234567890',
        categoryId: cat._id.toString(),
        subcategoryId: sub._id.toString(),
        images: [{ url: 'https://res.cloudinary.com/demo/spinach.jpg', publicId: 'prod_spinach' }],
        unitType: 'gram',
        unitValue: 250,
        sellingPricePaise: 3500,
        mrpPaise: 4000,
        stock: 20,
        isFeatured: true
      });
    expect(p1.status).toBe(201);
    expect(p1.body.data.product.discountPaise).toBe(500);
    expect(p1.body.data.product.availableStock).toBe(20);

    await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Fresh Tomatoes',
        sku: 'VEG-TOM-02',
        categoryId: cat._id.toString(),
        unitType: 'kg',
        unitValue: 1,
        sellingPricePaise: 6000,
        stock: 15,
        isFeatured: false
      });

    await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Red Onions',
        sku: 'VEG-ONI-03',
        categoryId: cat._id.toString(),
        unitType: 'kg',
        unitValue: 1,
        sellingPricePaise: 4500,
        stock: 0,
        isFeatured: true
      });

    // Search by SKU
    const skuSearch = await request(app).get('/api/v1/products?q=VEG-TOM');
    expect(skuSearch.status).toBe(200);
    expect(skuSearch.body.data.products).toHaveLength(1);
    expect(skuSearch.body.data.products[0].sku).toBe('VEG-TOM-02');

    // Filter by price range + availability + sort + pagination
    const filtered = await request(app).get(
      '/api/v1/products?minPricePaise=3000&maxPricePaise=6500&available=true&sort=price_desc&page=1&limit=1'
    );
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.products).toHaveLength(1);
    expect(filtered.body.data.products[0].sellingPricePaise).toBe(6000);
    expect(filtered.body.meta).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2
    });

    // Deactivate product hides from public
    await request(app)
      .delete(`/api/v1/products/${p1.body.data.product.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const afterDeact = await request(app).get(`/api/v1/products/${p1.body.data.product.slug}`);
    expect(afterDeact.status).toBe(404);
  });

  test('Inventory adjustments prevent negative/below-reserved stock, keep availability synced, and handle concurrency', async () => {
    const cat = await Category.create({ name: 'Dairy', slug: 'dairy', displayOrder: 1 });
    const prod = await Product.create({
      name: 'Farm Milk',
      slug: 'farm-milk',
      sku: 'DRY-MLK-01',
      categoryId: cat._id,
      unitType: 'litre',
      unitValue: 1,
      sellingPricePaise: 6500,
      stock: 10,
      reservedStock: 4,
      isAvailable: true
    });

    // Reject adjustment dropping stock below reservedStock (10 - 7 = 3 < 4)
    const belowReserved = await request(app)
      .post(`/api/v1/inventory/${prod._id}/adjust`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'DEDUCTION', quantityDelta: -7, reason: 'Damaged cartons' });
    expect(belowReserved.status).toBe(409);
    expect(belowReserved.body.error.code).toBe('INSUFFICIENT_STOCK');

    // Valid deduction bringing availableStock to 0 -> isAvailable becomes false
    const validDeduct = await request(app)
      .post(`/api/v1/inventory/${prod._id}/adjust`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'DEDUCTION', quantityDelta: -6, reason: 'Damaged cartons' });
    expect(validDeduct.status).toBe(200);
    expect(validDeduct.body.data.product.stock).toBe(4);
    expect(validDeduct.body.data.product.availableStock).toBe(0);
    expect(validDeduct.body.data.product.isAvailable).toBe(false);

    // Restock restores availability
    const restock = await request(app)
      .post(`/api/v1/inventory/${prod._id}/adjust`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'RESTOCK', quantityDelta: 5, reason: 'Morning supplier batch' });
    expect(restock.status).toBe(200);
    expect(restock.body.data.product.stock).toBe(9);
    expect(restock.body.data.product.availableStock).toBe(5);
    expect(restock.body.data.product.isAvailable).toBe(true);

    // Concurrent deductions: availableStock is 5, two concurrent -4 deductions cannot both succeed
    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/api/v1/inventory/${prod._id}/adjust`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'DEDUCTION', quantityDelta: -4, reason: 'Concurrent batch A' }),
      request(app)
        .post(`/api/v1/inventory/${prod._id}/adjust`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'DEDUCTION', quantityDelta: -4, reason: 'Concurrent batch B' })
    ]);

    const statuses = [c1.status, c2.status].sort();
    expect(statuses[0]).toBe(200);
    expect(statuses[1]).toBeGreaterThanOrEqual(409);

    const finalProd = await Product.findById(prod._id);
    expect(finalProd.stock).toBe(5); // 9 - 4 = 5 (never negative or below reserved 4)

    // Adjustment history recorded
    const histRes = await request(app)
      .get(`/api/v1/inventory/${prod._id}/history`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.adjustments).toHaveLength(3);
  });

  test('seedCoreCategories idempotently seeds all 12 core categories', async () => {
    const first = await seedCoreCategories();
    expect(first).toEqual({ totalCore: 12, createdCount: 12 });

    const second = await seedCoreCategories();
    expect(second).toEqual({ totalCore: 12, createdCount: 0 });
    expect(await Category.countDocuments({})).toBe(12);
  });
});
