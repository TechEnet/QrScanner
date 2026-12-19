const express = require('express');
const jwt = require('jsonwebtoken');
const router = express.Router();

function safeImage(value) {
  try { const url = new URL(value); return url.protocol === 'https:' ? url.href : undefined; }
  catch { return undefined; }
}

function clean(fields) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) =>
    value !== undefined && value !== null && String(value).trim() !== ''
  ));
}

const cache = new Map();
const inFlight = new Map();
const CACHE_TTL = 60 * 60 * 1000;
const CACHE_MAX = 1000;
async function cachedLookup(code) {
  const hit = cache.get(code);
  if (hit && hit.expires > Date.now()) return hit.data;
  cache.delete(code);
  if (inFlight.has(code)) return inFlight.get(code);
  const task = lookupPublic(code).then(data => {
    if (data.productName) {
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
      cache.set(code, { data, expires: Date.now() + CACHE_TTL });
    }
    return data;
  }).finally(() => inFlight.delete(code));
  inFlight.set(code, task);
  return task;
}

async function lookupPublic(code) {
  let result = {};
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json`, {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'EPANTRYScanner/1.0' }
    });
    if (r.ok) {
      const d = await r.json();
      const p = d.product;
      if (d.status === 1 && p?.product_name) {
        result = clean({
          productName: p.product_name, brand: p.brands,
          category: p.categories, quantity: p.quantity,
          weight: p.product_quantity != null && p.product_quantity_unit ? `${p.product_quantity} ${p.product_quantity_unit}` : undefined,
          country: p.countries, ingredients: p.ingredients_text || p.ingredients_text_en,
          nutritionGrade: p.nutriscore_grade || p.nutrition_grades,
          description: p.generic_name || p.generic_name_en,
          image: safeImage(p.image_front_url || p.image_url),
          source: 'Open Food Facts'
        });
      }
    }
  } catch (err) { console.warn('Open Food Facts lookup failed:', err.message); }
  if (result.productName) return result;
  try {
    const r = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${code}`, {
      signal: AbortSignal.timeout(8000)
    });
    if (r.ok) {
      const d = await r.json();
      const p = d.items?.[0];
      if (p?.title) return clean({
        productName: p.title, brand: p.brand, category: p.category,
        quantity: p.size, model: p.model, color: p.color,
        weight: p.weight, description: p.description,
        image: safeImage(p.images?.[0]), source: 'UPCitemdb'
      });
    }
  } catch (err) { console.warn('UPCitemdb lookup failed:', err.message); }
  return result;
}

router.post('/verify', async (req, res) => {
  try {
    jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ message: 'Please verify your email again.' });
  }
  const code = req.body?.code;
  if (typeof code !== 'string' || !/^(?:\d{8}|\d{12,14})$/.test(code)) {
    return res.status(400).json({ message: 'Enter a valid GTIN, EAN or UPC.' });
  }
  try {
    const external = await cachedLookup(code);
    if (external.productName) return res.json({ ...external, found: true, barcode: code });
    return res.json({ found: false, barcode: code, productName: 'Product not found' });
  } catch (err) {
    console.error('Product lookup failed:', err.message);
    return res.status(500).json({ message: 'Product lookup failed.' });
  }
});

module.exports = router;
