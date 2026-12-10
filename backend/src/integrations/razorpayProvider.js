const crypto = require('crypto');
const { timingSafeEqualString } = require('../utils/crypto');
const { ApiError } = require('../utils/ApiError');

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

function getAuthHeader(env) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw ApiError.internal('Razorpay credentials are not configured', 'PAYMENT_GATEWAY_UNCONFIGURED');
  }
  const token = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  return `Basic ${token}`;
}

async function razorpayRequest(path, { method = 'GET', body = null, env }) {
  const res = await fetch(`${RAZORPAY_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: getAuthHeader(env),
      'Content-Type': 'application/json'
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const desc = data?.error?.description || `Razorpay API error (${res.status})`;
    throw new ApiError(502, desc, { code: 'PAYMENT_GATEWAY_ERROR' });
  }
  return data;
}

async function createOrder({ amountPaise, currency = 'INR', receipt, notes = {} }, env) {
  return razorpayRequest('/orders', {
    method: 'POST',
    body: { amount: amountPaise, currency, receipt, notes },
    env
  });
}

async function fetchPayment(gatewayPaymentId, env) {
  return razorpayRequest(`/payments/${encodeURIComponent(gatewayPaymentId)}`, {
    method: 'GET',
    env
  });
}

async function fetchOrderPayments(gatewayOrderId, env) {
  return razorpayRequest(`/orders/${encodeURIComponent(gatewayOrderId)}/payments`, {
    method: 'GET',
    env
  });
}

async function createRefund({ gatewayPaymentId, amountPaise, receipt, notes = {} }, env) {
  return razorpayRequest(`/payments/${encodeURIComponent(gatewayPaymentId)}/refund`, {
    method: 'POST',
    body: {
      amount: amountPaise,
      speed: 'normal',
      receipt,
      notes
    },
    env
  });
}

async function fetchRefundsForPayment(gatewayPaymentId, env) {
  return razorpayRequest(`/payments/${encodeURIComponent(gatewayPaymentId)}/refunds`, {
    method: 'GET',
    env
  });
}

function verifyPaymentSignature({ razorpayOrderId, razorpayPaymentId, razorpaySignature }, env) {
  if (!env.RAZORPAY_KEY_SECRET) {
    throw ApiError.internal('Razorpay key secret is not configured', 'PAYMENT_GATEWAY_UNCONFIGURED');
  }
  const expected = crypto
    .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  return timingSafeEqualString(expected, String(razorpaySignature || ''));
}

function verifyWebhookSignature({ rawBody, signatureHeader }, env) {
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    throw ApiError.internal('Razorpay webhook secret is not configured', 'PAYMENT_GATEWAY_UNCONFIGURED');
  }
  if (!rawBody || !signatureHeader) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');

  return timingSafeEqualString(expected, String(signatureHeader));
}

module.exports = {
  createOrder,
  fetchPayment,
  fetchOrderPayments,
  createRefund,
  fetchRefundsForPayment,
  verifyPaymentSignature,
  verifyWebhookSignature
};
