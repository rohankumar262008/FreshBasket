const { Cart } = require('../models/Cart');
const { Product } = require('../models/Product');
const { calculateOrderPricing, evaluateCoupon } = require('./pricing.service');
const { ApiError } = require('../utils/ApiError');

async function buildCartResponse(cartDoc, userId) {
  const items = cartDoc?.items || [];
  if (items.length === 0) {
    const emptyPricing = await calculateOrderPricing({
      itemsWithProducts: [],
      couponCode: null,
      userId
    });
    return {
      items: [],
      couponCode: null,
      couponError: null,
      pricing: emptyPricing.pricing
    };
  }

  const productIds = items.map((i) => i.productId);
  const products = await Product.find({ _id: { $in: productIds } });
  const productMap = new Map(products.map((p) => [p._id.toString(), p]));

  const activeItems = [];
  for (const item of items) {
    const product = productMap.get(item.productId.toString());
    if (product && product.isActive) {
      activeItems.push({ product, quantity: item.quantity });
    }
  }

  const computed = await calculateOrderPricing({
    itemsWithProducts: activeItems,
    couponCode: cartDoc.couponCode,
    userId,
    strictCoupon: false
  });

  return {
    items: computed.pricedItems.map((entry) => ({
      productId: entry.product._id.toString(),
      name: entry.product.name,
      slug: entry.product.slug,
      sku: entry.product.sku,
      imageUrl: entry.product.images?.[0]?.url || '',
      unitType: entry.product.unitType,
      unitValue: entry.product.unitValue,
      unitPricePaise: entry.unitPricePaise,
      gstRateBps: entry.gstRateBps,
      quantity: entry.quantity,
      availableStock: Math.max(0, entry.product.stock - entry.product.reservedStock),
      inStock: entry.product.stock - entry.product.reservedStock >= entry.quantity,
      lineTotalPaise: entry.lineTotalPaise,
      discountSharePaise: entry.discountSharePaise,
      taxPaise: entry.taxPaise
    })),
    couponCode: computed.coupon ? computed.coupon.code : null,
    couponError: computed.couponError,
    pricing: computed.pricing
  };
}

async function getCart(userId) {
  const cart = await Cart.findOne({ userId });
  return buildCartResponse(cart, userId);
}

async function addItem(userId, { productId, quantity }) {
  const product = await Product.findOne({ _id: productId, isActive: true });
  if (!product) {
    throw ApiError.notFound('Product not found or inactive', 'PRODUCT_NOT_FOUND');
  }

  let cart = await Cart.findOne({ userId });
  if (!cart) {
    cart = new Cart({ userId, items: [] });
  }

  const existing = cart.items.find((i) => i.productId.toString() === productId);
  const nextQty = (existing ? existing.quantity : 0) + quantity;
  const availableStock = Math.max(0, product.stock - product.reservedStock);

  if (nextQty > availableStock) {
    throw ApiError.conflict(
      `Only ${availableStock} unit(s) available in stock`,
      'INSUFFICIENT_STOCK'
    );
  }

  if (existing) {
    existing.quantity = nextQty;
  } else {
    cart.items.push({ productId, quantity });
  }

  await cart.save();
  return buildCartResponse(cart, userId);
}

async function updateItemQuantity(userId, productId, quantity) {
  const cart = await Cart.findOne({ userId });
  if (!cart) {
    throw ApiError.notFound('Cart not found', 'CART_NOT_FOUND');
  }

  const idx = cart.items.findIndex((i) => i.productId.toString() === productId);
  if (idx === -1) {
    throw ApiError.notFound('Item not found in cart', 'CART_ITEM_NOT_FOUND');
  }

  if (quantity === 0) {
    cart.items.splice(idx, 1);
    if (cart.items.length === 0) {
      cart.couponCode = null;
    }
    await cart.save();
    return buildCartResponse(cart, userId);
  }

  const product = await Product.findOne({ _id: productId, isActive: true });
  if (!product) {
    throw ApiError.notFound('Product not found or inactive', 'PRODUCT_NOT_FOUND');
  }

  const availableStock = Math.max(0, product.stock - product.reservedStock);
  if (quantity > availableStock) {
    throw ApiError.conflict(
      `Only ${availableStock} unit(s) available in stock`,
      'INSUFFICIENT_STOCK'
    );
  }

  cart.items[idx].quantity = quantity;
  await cart.save();
  return buildCartResponse(cart, userId);
}

async function removeItem(userId, productId) {
  return updateItemQuantity(userId, productId, 0);
}

async function clearCart(userId) {
  await Cart.findOneAndUpdate(
    { userId },
    { $set: { items: [], couponCode: null } },
    { upsert: true }
  );
  return getCart(userId);
}

async function applyCoupon(userId, code) {
  const cart = await Cart.findOne({ userId });
  if (!cart || cart.items.length === 0) {
    throw ApiError.badRequest('Cannot apply coupon to an empty cart', [], 'EMPTY_CART');
  }

  const products = await Product.find({
    _id: { $in: cart.items.map((i) => i.productId) },
    isActive: true
  });
  const productMap = new Map(products.map((p) => [p._id.toString(), p]));
  let subtotalPaise = 0;
  for (const item of cart.items) {
    const p = productMap.get(item.productId.toString());
    if (p) subtotalPaise += p.sellingPricePaise * item.quantity;
  }

  const evaluation = await evaluateCoupon({ couponCode: code, subtotalPaise, userId });
  if (evaluation.error) {
    throw ApiError.badRequest(evaluation.error, [], 'INVALID_COUPON');
  }

  cart.couponCode = evaluation.coupon.code;
  await cart.save();
  return buildCartResponse(cart, userId);
}

async function removeCoupon(userId) {
  const cart = await Cart.findOneAndUpdate(
    { userId },
    { $set: { couponCode: null } },
    { returnDocument: 'after' }
  );
  return buildCartResponse(cart, userId);
}

module.exports = {
  getCart,
  addItem,
  updateItemQuantity,
  removeItem,
  clearCart,
  applyCoupon,
  removeCoupon
};
