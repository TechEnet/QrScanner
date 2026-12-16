const mongoose = require('mongoose');
module.exports = mongoose.model('Product', new mongoose.Schema({
  productName: { type: String, required: true },
  batchNumber: { type: String, required: true, unique: true },
  barcode: { type: String, index: true },
  manufacturer: String,
  manufacturingDate: Date,
  expiryDate: Date,
  description: String
}, { timestamps: true }));

