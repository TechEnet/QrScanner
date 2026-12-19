const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  productId: { type: String, required: true, trim: true },
  productName: { type: String, required: true, trim: true },
  barcode: { type: String, required: true, match: /^(?:\d{8}|\d{12,14})$/ },
  batchFirst3: { type: String, required: true, match: /^\d{3}$/ },
  manufacturer: { type: String, required: true },
  fssaiLicenseNumber: { type: String, required: true, match: /^\d{14}$/ },
  factoryAddress: { type: String, required: true },
  brand: String, quantity: String, image: String, description: String,
  country: String, isDemo: { type: Boolean, default: false }
}, { timestamps: true, collection: 'facilities' });
schema.index({ barcode: 1, batchFirst3: 1 }, { unique: true });
module.exports = mongoose.model('Batch', schema);
