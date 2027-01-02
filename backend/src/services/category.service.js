const mongoose = require('mongoose');
const { Category } = require('../models/Category');
const { recordAuditLog } = require('./audit.service');
const { slugify } = require('../utils/slug');
const { ApiError } = require('../utils/ApiError');

async function listCategories({ parentId, includeInactive = false } = {}) {
  const filter = {};
  if (!includeInactive) {
    filter.isActive = true;
  }

  if (parentId !== undefined) {
    if (parentId === 'null' || parentId === null || parentId === '') {
      filter.parentId = null;
    } else if (mongoose.isValidObjectId(parentId)) {
      filter.parentId = parentId;
    } else {
      throw ApiError.validation('Invalid parentId filter', [
        { field: 'parentId', message: 'Must be a valid ObjectId or "null"' }
      ]);
    }
  }

  const categories = await Category.find(filter).sort({ displayOrder: 1, name: 1 });
  return categories.map((c) => c.toSafeJSON());
}

async function getCategoryByIdOrSlug(idOrSlug, { includeInactive = false } = {}) {
  const query = mongoose.isValidObjectId(idOrSlug)
    ? { _id: idOrSlug }
    : { slug: String(idOrSlug).trim().toLowerCase() };

  if (!includeInactive) {
    query.isActive = true;
  }

  const category = await Category.findOne(query);
  if (!category) {
    throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  }

  const subFilter = { parentId: category._id };
  if (!includeInactive) {
    subFilter.isActive = true;
  }
  const subcategories = await Category.find(subFilter).sort({ displayOrder: 1, name: 1 });

  return {
    ...category.toSafeJSON(),
    subcategories: subcategories.map((s) => s.toSafeJSON())
  };
}

async function createCategory(payload, { adminId, req }) {
  const resolvedSlug = payload.slug || slugify(payload.name);
  if (!resolvedSlug) {
    throw ApiError.validation('Unable to derive valid slug from name', [
      { field: 'name', message: 'Provide alphanumeric characters or an explicit slug' }
    ]);
  }

  const existingSlug = await Category.findOne({ slug: resolvedSlug });
  if (existingSlug) {
    throw ApiError.conflict(`Category with slug '${resolvedSlug}' already exists`, 'DUPLICATE_SLUG');
  }

  if (payload.parentId) {
    const parent = await Category.findById(payload.parentId);
    if (!parent || !parent.isActive) {
      throw ApiError.badRequest('Parent category not found or inactive', [], 'INVALID_PARENT_CATEGORY');
    }
  }

  const category = await Category.create({
    name: payload.name,
    slug: resolvedSlug,
    description: payload.description || '',
    image: payload.image || { url: '', publicId: '' },
    parentId: payload.parentId || null,
    displayOrder: payload.displayOrder ?? 0,
    isActive: payload.isActive ?? true
  });

  await recordAuditLog({
    actorRole: 'admin',
    actorId: adminId,
    action: 'CATEGORY_CREATED',
    resourceType: 'Category',
    resourceId: category._id.toString(),
    afterState: category.toSafeJSON(),
    req
  });

  return category.toSafeJSON();
}

async function updateCategory(id, updates, { adminId, req }) {
  const category = await Category.findById(id);
  if (!category) {
    throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  }

  const beforeState = category.toSafeJSON();

  if (updates.slug && updates.slug !== category.slug) {
    const duplicate = await Category.findOne({ slug: updates.slug, _id: { $ne: category._id } });
    if (duplicate) {
      throw ApiError.conflict(`Category with slug '${updates.slug}' already exists`, 'DUPLICATE_SLUG');
    }
  }

  if (updates.parentId !== undefined) {
    if (updates.parentId === id) {
      throw ApiError.badRequest('A category cannot be its own parent', [], 'INVALID_PARENT_CATEGORY');
    }
    if (updates.parentId !== null) {
      const parent = await Category.findById(updates.parentId);
      if (!parent) {
        throw ApiError.badRequest('Parent category not found', [], 'INVALID_PARENT_CATEGORY');
      }
      if (parent.parentId && parent.parentId.toString() === id) {
        throw ApiError.badRequest('Circular category hierarchy is not allowed', [], 'INVALID_PARENT_CATEGORY');
      }
    }
  }

  const normalizedUpdates = { ...updates };
  if (normalizedUpdates.image === null) {
    normalizedUpdates.image = { url: '', publicId: '' };
  }

  Object.assign(category, normalizedUpdates);
  await category.save();

  const afterState = category.toSafeJSON();
  await recordAuditLog({
    actorRole: 'admin',
    actorId: adminId,
    action: 'CATEGORY_UPDATED',
    resourceType: 'Category',
    resourceId: category._id.toString(),
    beforeState,
    afterState,
    req
  });

  return afterState;
}

async function deactivateCategory(id, { adminId, req }) {
  const category = await Category.findById(id);
  if (!category) {
    throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  }

  const beforeState = category.toSafeJSON();
  category.isActive = false;
  await category.save();

  const afterState = category.toSafeJSON();
  await recordAuditLog({
    actorRole: 'admin',
    actorId: adminId,
    action: 'CATEGORY_DEACTIVATED',
    resourceType: 'Category',
    resourceId: category._id.toString(),
    beforeState,
    afterState,
    req
  });

  return afterState;
}

module.exports = {
  listCategories,
  getCategoryByIdOrSlug,
  createCategory,
  updateCategory,
  deactivateCategory
};
