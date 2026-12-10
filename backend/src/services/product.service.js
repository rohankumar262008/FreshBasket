const mongoose = require('mongoose');
const { Product } = require('../models/Product');
const { Category } = require('../models/Category');
const { InventoryAdjustment } = require('../models/InventoryAdjustment');
const { runInTransaction } = require('../config/database');
const { recordAuditLog } = require('./audit.service');
const { slugify, escapeRegex } = require('../utils/slug');
const { assertPaise } = require('../utils/money');
const { ApiError } = require('../utils/ApiError');

async function validateCategoryReferences(categoryId, subcategoryId) {
  const category = await Category.findById(categoryId);
  if (!category || !category.isActive) {
    throw ApiError.badRequest('Category not found or inactive', [], 'INVALID_CATEGORY');
  }

  if (subcategoryId) {
    const sub = await Category.findById(subcategoryId);
    if (!sub || !sub.isActive) {
      throw ApiError.badRequest('Subcategory not found or inactive', [], 'INVALID_SUBCATEGORY');
    }
    if (sub.parentId && sub.parentId.toString() !== category._id.toString()) {
      throw ApiError.badRequest(
        'Subcategory does not belong to the specified category',
        [],
        'INVALID_SUBCATEGORY'
      );
    }
  }
}

async function listProducts(query, { isAdmin = false } = {}) {
  const filter = {};
  if (!isAdmin || !query.includeInactive) {
    filter.isActive = true;
  }

  if (query.q) {
    const safeRegex = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ name: safeRegex }, { sku: safeRegex }];
  }

  if (query.categorySlug) {
    const cat = await Category.findOne({ slug: query.categorySlug.toLowerCase(), isActive: true });
    if (!cat) {
      return {
        items: [],
        meta: { page: query.page, limit: query.limit, total: 0, totalPages: 0 }
      };
    }
    filter.$and = filter.$and || [];
    filter.$and.push({ $or: [{ categoryId: cat._id }, { subcategoryId: cat._id }] });
  }

  if (query.categoryId) {
    filter.categoryId = query.categoryId;
  }
  if (query.subcategoryId) {
    filter.subcategoryId = query.subcategoryId;
  }

  if (query.minPricePaise !== undefined || query.maxPricePaise !== undefined) {
    filter.sellingPricePaise = {};
    if (query.minPricePaise !== undefined) {
      filter.sellingPricePaise.$gte = query.minPricePaise;
    }
    if (query.maxPricePaise !== undefined) {
      filter.sellingPricePaise.$lte = query.maxPricePaise;
    }
  }

  if (query.available !== undefined) {
    filter.isAvailable = query.available;
    if (query.available === true) {
      filter.$expr = { $gt: [{ $subtract: ['$stock', '$reservedStock'] }, 0] };
    }
  } else if (query.inStock !== undefined) {
    if (query.inStock === true) {
      filter.$expr = { $gt: [{ $subtract: ['$stock', '$reservedStock'] }, 0] };
    } else {
      filter.$expr = { $lte: [{ $subtract: ['$stock', '$reservedStock'] }, 0] };
    }
  }

  if (query.featured !== undefined) filter.isFeatured = query.featured;
  if (query.isPopular !== undefined) filter.isPopular = query.isPopular;
  if (query.isBestSeller !== undefined) filter.isBestSeller = query.isBestSeller;
  if (query.isRecommended !== undefined) filter.isRecommended = query.isRecommended;
  if (query.unitType) filter.unitType = query.unitType;

  const sortMap = {
    price_asc: { sellingPricePaise: 1, _id: 1 },
    price_desc: { sellingPricePaise: -1, _id: -1 },
    newest: { createdAt: -1, _id: -1 },
    popular: { soldCount: -1, isPopular: -1, createdAt: -1 }
  };
  const sort = sortMap[query.sort] || sortMap.newest;

  const page = query.page || 1;
  const limit = query.limit || 20;
  const skip = (page - 1) * limit;

  const [docs, total] = await Promise.all([
    Product.find(filter).sort(sort).skip(skip).limit(limit),
    Product.countDocuments(filter)
  ]);

  return {
    items: docs.map((d) => d.toSafeJSON()),
    meta: {
      page,
      limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit)
    }
  };
}

async function getProductByIdOrSlug(idOrSlug, { isAdmin = false } = {}) {
  const query = mongoose.isValidObjectId(idOrSlug)
    ? { _id: idOrSlug }
    : { slug: String(idOrSlug).trim().toLowerCase() };

  if (!isAdmin) {
    query.isActive = true;
  }

  const product = await Product.findOne(query);
  if (!product) {
    throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  }

  return product.toSafeJSON();
}

async function createProduct(payload, { adminId, req }) {
  assertPaise(payload.sellingPricePaise, 'sellingPricePaise');
  if (payload.mrpPaise !== undefined && payload.mrpPaise !== null) {
    assertPaise(payload.mrpPaise, 'mrpPaise');
    if (payload.mrpPaise < payload.sellingPricePaise) {
      throw ApiError.validation('mrpPaise must be greater than or equal to sellingPricePaise', [
        { field: 'mrpPaise', message: 'Cannot be less than sellingPricePaise' }
      ]);
    }
  }

  await validateCategoryReferences(payload.categoryId, payload.subcategoryId);

  const resolvedSlug = payload.slug || slugify(payload.name);
  if (!resolvedSlug) {
    throw ApiError.validation('Unable to derive valid slug from product name', [
      { field: 'name', message: 'Provide alphanumeric characters or an explicit slug' }
    ]);
  }
  const normalizedSku = payload.sku.trim().toUpperCase();

  let created;
  await runInTransaction(async (session) => {
    const initialStock = payload.stock ?? 0;
    const isAvailable = payload.isAvailable !== undefined ? payload.isAvailable && initialStock > 0 : initialStock > 0;

    const [doc] = await Product.create(
      [
        {
          name: payload.name,
          slug: resolvedSlug,
          description: payload.description || '',
          sku: normalizedSku,
          ...(payload.barcode ? { barcode: payload.barcode } : {}),
          categoryId: payload.categoryId,
          subcategoryId: payload.subcategoryId || null,
          images: payload.images || [],
          unitType: payload.unitType,
          unitValue: payload.unitValue ?? 1,
          sellingPricePaise: payload.sellingPricePaise,
          mrpPaise: payload.mrpPaise ?? null,
          gstRateBps: payload.gstRateBps ?? 0,
          hsnCode: payload.hsnCode || '',
          stock: initialStock,
          reservedStock: 0,
          lowStockThreshold: payload.lowStockThreshold ?? 5,
          isAvailable,
          isFeatured: payload.isFeatured ?? false,
          isPopular: payload.isPopular ?? false,
          isBestSeller: payload.isBestSeller ?? false,
          isRecommended: payload.isRecommended ?? false,
          tags: payload.tags || [],
          isActive: true
        }
      ],
      { session }
    );

    if (initialStock > 0) {
      await InventoryAdjustment.create(
        [
          {
            productId: doc._id,
            type: 'RESTOCK',
            previousStock: 0,
            quantityDelta: initialStock,
            newStock: initialStock,
            reservedStockSnapshot: 0,
            reason: 'Initial product stock on creation',
            adjustedByAdminId: adminId
          }
        ],
        { session }
      );
    }

    await recordAuditLog({
      actorRole: 'admin',
      actorId: adminId,
      action: 'PRODUCT_CREATED',
      resourceType: 'Product',
      resourceId: doc._id.toString(),
      afterState: doc.toSafeJSON(),
      req,
      session
    });

    created = doc;
  });

  return created.toSafeJSON();
}

async function updateProduct(id, updates, { adminId, req }) {
  const product = await Product.findById(id);
  if (!product) {
    throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  }

  const beforeState = product.toSafeJSON();

  const nextSelling = updates.sellingPricePaise ?? product.sellingPricePaise;
  const nextMrp = updates.mrpPaise !== undefined ? updates.mrpPaise : product.mrpPaise;
  assertPaise(nextSelling, 'sellingPricePaise');
  if (nextMrp !== null && nextMrp !== undefined) {
    assertPaise(nextMrp, 'mrpPaise');
    if (nextMrp < nextSelling) {
      throw ApiError.validation('mrpPaise must be greater than or equal to sellingPricePaise', [
        { field: 'mrpPaise', message: 'Cannot be less than sellingPricePaise' }
      ]);
    }
  }

  const nextCatId = updates.categoryId || product.categoryId.toString();
  const nextSubId = updates.subcategoryId !== undefined ? updates.subcategoryId : product.subcategoryId;
  if (updates.categoryId || updates.subcategoryId !== undefined) {
    await validateCategoryReferences(nextCatId, nextSubId);
  }

  if (updates.sku) {
    updates.sku = updates.sku.trim().toUpperCase();
  }
  if (updates.barcode === null) {
    product.barcode = undefined;
    delete updates.barcode;
  }

  Object.assign(product, updates);

  // Keep availability consistent with availableStock
  if (product.stock - product.reservedStock <= 0) {
    product.isAvailable = false;
  }

  await product.save();
  const afterState = product.toSafeJSON();

  await recordAuditLog({
    actorRole: 'admin',
    actorId: adminId,
    action: 'PRODUCT_UPDATED',
    resourceType: 'Product',
    resourceId: product._id.toString(),
    beforeState,
    afterState,
    req
  });

  return afterState;
}

async function deactivateProduct(id, { adminId, req }) {
  const product = await Product.findById(id);
  if (!product) {
    throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  }

  const beforeState = product.toSafeJSON();
  product.isActive = false;
  product.isAvailable = false;
  await product.save();

  const afterState = product.toSafeJSON();
  await recordAuditLog({
    actorRole: 'admin',
    actorId: adminId,
    action: 'PRODUCT_DEACTIVATED',
    resourceType: 'Product',
    resourceId: product._id.toString(),
    beforeState,
    afterState,
    req
  });

  return afterState;
}

module.exports = {
  listProducts,
  getProductByIdOrSlug,
  createProduct,
  updateProduct,
  deactivateProduct
};
