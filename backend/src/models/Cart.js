const mongoose = require('mongoose');

const cartItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'quantity must be a positive integer'
      }
    }
  },
  { _id: false }
);

const cartSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true
    },
    items: {
      type: [cartItemSchema],
      default: []
    },
    couponCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

const Cart = mongoose.models.Cart || mongoose.model('Cart', cartSchema);

module.exports = { Cart };
