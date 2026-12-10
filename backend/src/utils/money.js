/**
 * Integer-paise monetary utilities (100 paise = ₹1 INR).
 * Prevents floating-point rounding drift across pricing, coupons, payouts, and payments.
 */

function assertPaise(value, fieldName = 'amountPaise') {
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError(`${fieldName} must be a non-negative integer in paise`);
  }
  return value;
}

function rupeesToPaise(rupees) {
  if (typeof rupees !== 'number' || !Number.isFinite(rupees) || rupees < 0) {
    throw new TypeError('rupees must be a finite non-negative number');
  }
  return Math.round(rupees * 100);
}

function paiseToRupeesString(paise) {
  assertPaise(paise, 'paise');
  return (paise / 100).toFixed(2);
}

function calculatePercentagePaise(basePaise, percentage) {
  assertPaise(basePaise, 'basePaise');
  if (!Number.isInteger(percentage) || percentage < 0 || percentage > 100) {
    throw new TypeError('percentage must be an integer between 0 and 100');
  }
  return Math.round((basePaise * percentage) / 100);
}

module.exports = {
  assertPaise,
  rupeesToPaise,
  paiseToRupeesString,
  calculatePercentagePaise
};
