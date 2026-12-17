const express = require('express');
const jwt = require('jsonwebtoken');
const Batch = require('../models/Batch');

const router = express.Router();

// Verify authenticated user
function verifyUser(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({
      message: 'Please verify your email first.'
    });
  }

  try {
    req.user = jwt.verify(
      authHeader.split(' ')[1],
      process.env.JWT_SECRET
    );

    next();

  } catch (error) {
    return res.status(401).json({
      message: 'Session expired. Please verify again.'
    });
  }
}

// Find manufacturing details
router.post('/verify', verifyUser, async (req, res) => {
  try {
    const last4 = String(req.body?.last4 || '').trim();

    const productId = String(
      req.body?.productId || ''
    ).trim();

    const barcode = String(
      req.body?.barcode || ''
    ).trim();

    if (!/^\d{4}$/.test(last4)) {
      return res.status(400).json({
        message: 'Enter the last 4 digits of your batch number.'
      });
    }

    if (productId.length > 100 || barcode.length > 256) {
      return res.status(400).json({
        message: 'Invalid product code.'
      });
    }

    const query = {
      batchLast4: last4
    };

    if (productId) {
      query.productId = productId;
    }

    if (barcode) {
      query.barcode = barcode;
    }

    const products = await Batch.find(query)
      .limit(2)
      .lean();

    if (products.length === 0) {
      return res.status(404).json({
        message: 'Manufacturing details not found.'
      });
    }

    // Prevent incorrect matching
    if (products.length > 1) {
      return res.status(409).json({
        message: 'Multiple batches found. Please scan the product barcode first.'
      });
    }

    const product = products[0];

    return res.json({
      found: true,
      type: 'manufacturing',

      productId: product.productId,
      productName: product.productName,
      barcode: product.barcode,
      brand: product.brand,

      manufacturer: product.manufacturer,

      manufacturingLocation:
        product.manufacturingLocation,

      factoryAddress: product.factoryAddress,

      batchNumber: product.batchNumber,

      manufacturingDate:
        product.manufacturingDate,

      expiryDate: product.expiryDate,

      country: product.country,
      quantity: product.quantity,
      description: product.description,
      image: product.image,

      isDemo: product.isDemo,

      source: 'Registered manufacturing data'
    });

  } catch (error) {
    console.error('Batch lookup error:', error.message);

    return res.status(500).json({
      message: 'Unable to find manufacturing details.'
    });
  }
});

module.exports = router;