const express = require('express');
const jwt = require('jsonwebtoken');
const Batch = require('../models/Batch');
const router = express.Router();
router.post('/verify', async (req, res) => {
  try { jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), process.env.JWT_SECRET, { algorithms: ['HS256'] }); }
  catch { return res.status(401).json({ message: 'Please verify your email again.' }); }
  const code = req.body?.code;
  if (typeof code !== 'string' || !/^(?:\d{8}|\d{12,14})$/.test(code)) return res.status(400).json({ message: 'Enter a valid GTIN, EAN or UPC.' });
  try {
    const row = await Batch.findOne({ barcode: code }).sort({ _id: 1 }).lean();
    if (row) {
      const { productId, productName, brand, quantity, image, description, country, isDemo } = row;
      return res.json({ found: true, barcode: code, productId, productName, brand, quantity, image, description, country, isDemo, source: 'EPANTRY' });
    }
    try {
      const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json`, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'EPANTRYScanner/1.0' } });
      if (r.ok) { const d = await r.json(); const p = d.product; if (d.status === 1 && p?.product_name) return res.json({ found: true, barcode: code, productName: p.product_name, brand: p.brands, quantity: p.quantity, image: p.image_front_url, source: 'Open Food Facts' }); }
    } catch {}
    try {
      const r = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${code}`, { signal: AbortSignal.timeout(8000) });
      if (r.ok) { const d = await r.json(); const p = d.items?.[0]; if (p?.title) return res.json({ found: true, barcode: code, productName: p.title, brand: p.brand, image: p.images?.[0], source: 'UPCitemdb' }); }
    } catch {}
    return res.json({ found: false, barcode: code, productName: 'Product not found' });
  } catch { res.status(500).json({ message: 'Product lookup failed.' }); }
});
module.exports = router;
