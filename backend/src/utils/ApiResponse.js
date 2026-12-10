/**
 * Sends the standardized FreshBasket success JSON envelope.
 */
function sendSuccess(res, { statusCode = 200, message = 'OK', data = null, meta = null } = {}) {
  const payload = {
    success: true,
    message,
    data
  };

  if (meta !== null && meta !== undefined) {
    payload.meta = meta;
  }

  return res.status(statusCode).json(payload);
}

module.exports = { sendSuccess };
