const mongoose = require('mongoose');

const batchSchema = new mongoose.Schema(
  {
    productId: {
      type: String,
      required: true,
      trim: true
    },

    productName: {
      type: String,
      required: true
    },

    barcode: {
      type: String,
      required: true,
      trim: true
    },

    brand: String,

    manufacturer: {
      type: String,
      required: true
    },

    manufacturingLocation: String,

    factoryAddress: String,

    batchNumber: {
      type: String,
      required: true,
      trim: true
    },

    batchLast4: {
      type: String,
      required: true,
      match: /^\d{4}$/
    },

    manufacturingDate: Date,

    expiryDate: Date,

    country: String,

    quantity: String,

    description: String,

    image: String,

    isDemo: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

batchSchema.index(
  { productId: 1, batchNumber: 1 },
  { unique: true }
);

batchSchema.index({
  productId: 1,
  batchLast4: 1
});

batchSchema.index({
  barcode: 1,
  batchLast4: 1
});

module.exports = mongoose.model('Batch', batchSchema);