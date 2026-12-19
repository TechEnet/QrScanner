const express = require('express');
const jwt = require('jsonwebtoken');
const Batch = require('../models/Batch');
const router = express.Router();
router.post('/verify', async (req, res) => {
  try { jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), process.env.JWT_SECRET, { algorithms: ['HS256'] }); }
  catch { return res.status(401).json({ message: 'Please verify your email again.' }); }
  const { barcode, first3 } = req.body || {};
  if (typeof barcode !== 'string' || !/^(?:\d{8}|\d{12,14})$/.test(barcode) || typeof first3 !== 'string' || !/^\d{3}$/.test(first3)) return res.status(400).json({ message: 'Identify a product and enter the first 3 digits.' });
  try {
    const rows = await Batch.find({ barcode, batchFirst3: first3 }).limit(2).lean();
    if (!rows.length) return res.status(404).json({ message: 'No facility found for this product and batch prefix.' });
    if (rows.length > 1) return res.status(409).json({ message: 'Multiple facilities match. Contact support.' });
    const { manufacturer, fssaiLicenseNumber, factoryAddress, isDemo } = rows[0];
    if (!manufacturer || !/^\d{14}$/.test(fssaiLicenseNumber || '') || !factoryAddress) return res.status(409).json({ message: 'Facility information is incomplete.' });
    res.json({ found: true, manufacturer, fssaiLicenseNumber, factoryAddress, isDemo });
  } catch { res.status(500).json({ message: 'Facility lookup failed.' }); }
});
module.exports = router;
