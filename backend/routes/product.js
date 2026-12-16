const express = require('express');
const jwt = require('jsonwebtoken');

const router = express.Router();

const FOOD_API =
  process.env.OPEN_FOOD_FACTS_API ||
  'https://world.openfoodfacts.org/api/v2/product';

const UPC_API =
  process.env.UPC_ITEM_DB_API ||
  'https://api.upcitemdb.com/prod/trial/lookup';

// Verify user JWT
function verifyUser(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      message: 'Please verify your email first.'
    });
  }

  try {
    const token = authHeader.split(' ')[1];

    req.user = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    next();

  } catch (error) {
    return res.status(401).json({
      message: 'Session expired. Please verify your email again.'
    });
  }
}

// Temporary product cache
const cache = new Map();
const CACHE_TIME = 30 * 60 * 1000;
const MAX_CACHE_SIZE = 500;

function getCachedProduct(code) {
  const item = cache.get(code);

  if (!item) return null;

  if (Date.now() > item.expiresAt) {
    cache.delete(code);
    return null;
  }

  return item.product;
}

function saveCachedProduct(code, product) {
  if (cache.size >= MAX_CACHE_SIZE) {
    cache.delete(cache.keys().next().value);
  }

  cache.set(code, {
    product,
    expiresAt: Date.now() + CACHE_TIME
  });
}

// Basic per-user lookup rate limit
const lookupLimits = new Map();

function limitLookups(req, res, next) {
  const now = Date.now();

  for (const [key, value] of lookupLimits) {
    if (value.expiresAt <= now) {
      lookupLimits.delete(key);
    }
  }

  const key = String(
    req.user.id ||
    req.user.userId ||
    req.user.sub ||
    req.user.email ||
    req.ip
  );

  let entry = lookupLimits.get(key);

  if (!entry) {
    entry = {
      count: 0,
      expiresAt: now + 60000
    };

    lookupLimits.set(key, entry);
  }

  if (entry.count >= 10) {
    return res.status(429).json({
      message: 'Too many searches. Please wait one minute.'
    });
  }

  entry.count++;
  next();
}

// Open Food Facts API
async function searchFoodProduct(code) {
  const fields = [
    'product_name',
    'product_name_en',
    'brands',
    'categories',
    'quantity',
    'ingredients_text',
    'countries',
    'image_front_url',
    'image_url',
    'generic_name',
    'nutriscore_grade'
  ].join(',');

  const url =
    `${FOOD_API}/${encodeURIComponent(code)}.json` +
    `?fields=${encodeURIComponent(fields)}`;

  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'QRScanner/1.0 (Product Lookup)'
    },
    signal: AbortSignal.timeout(10000)
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(
      `Open Food Facts API: ${response.status}`
    );
  }

  const data = await response.json();

  if (data.status !== 1 || !data.product) {
    return null;
  }

  const item = data.product;

  return {
    found: true,
    type: 'barcode',

    productName:
      item.product_name ||
      item.product_name_en ||
      'Unknown product',

    barcode: code,
    brand: item.brands || '',
    manufacturer: '',
    category: item.categories || '',
    quantity: item.quantity || '',
    ingredients: item.ingredients_text || '',
    country: item.countries || '',

    image:
      item.image_front_url ||
      item.image_url ||
      '',

    description: item.generic_name || '',

    nutritionGrade:
      item.nutriscore_grade || '',

    batchNumber: null,
    manufacturingDate: null,
    expiryDate: null,

    source: 'Open Food Facts'
  };
}

// UPCitemdb API
async function searchGeneralProduct(code) {
  const url = new URL(UPC_API);

  url.searchParams.set('upc', code);

  const response = await fetch(url, {
    headers: {
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(10000)
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(
      `UPCitemdb API: ${response.status}`
    );
  }

  const data = await response.json();

  if (!data.items || data.items.length === 0) {
    return null;
  }

  const item = data.items[0];

  return {
    found: true,
    type: 'barcode',

    productName:
      item.title || 'Unknown product',

    barcode: code,
    brand: item.brand || '',
    manufacturer: '',
    category: item.category || '',
    quantity: item.size || '',
    model: item.model || '',
    color: item.color || '',
    weight: item.weight || '',
    currency: item.currency || '',

    image: item.images?.[0] || '',
    description: item.description || '',

    batchNumber: null,
    manufacturingDate: null,
    expiryDate: null,

    source: 'UPCitemdb'
  };
}

// Decode embedded QR information
function decodeRawData(code) {
  let decodedData = null;

  try {
    decodedData = JSON.parse(code);
  } catch {
    // Code contains plain text or URL
  }

  return {
    found: null,
    type: 'raw',
    productName: 'Decoded code information',
    rawData: code,
    decodedData,
    source: 'Direct code decoding',
    description:
      'This is the information encoded in the scanned or entered code.'
  };
}

// Product lookup endpoint
router.post(
  '/verify',
  verifyUser,
  limitLookups,
  async (req, res) => {

    const code =
      typeof req.body?.code === 'string'
        ? req.body.code.trim()
        : '';

    if (!code || code.length > 2048) {
      return res.status(400).json({
        message: 'Please enter or scan a valid code.'
      });
    }

    console.log('Product code received:', code.length, 'characters');

    // Standard GTIN barcode lengths
    const isBarcode =
      /^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code);

    // Non-standard codes and embedded QR data
    if (!isBarcode) {
      return res.json(decodeRawData(code));
    }

    // Check temporary cache
    const cachedProduct = getCachedProduct(code);

    if (cachedProduct) {
      return res.json(cachedProduct);
    }

    let apiFailed = false;

    // First API: Open Food Facts
    try {
      const product = await searchFoodProduct(code);

      if (product) {
        saveCachedProduct(code, product);
        return res.json(product);
      }

    } catch (error) {
      apiFailed = true;

      console.error(
        'Open Food Facts error:',
        error.message
      );
    }

    // Second API: UPCitemdb
    try {
      const product = await searchGeneralProduct(code);

      if (product) {
        saveCachedProduct(code, product);
        return res.json(product);
      }

    } catch (error) {
      apiFailed = true;

      console.error(
        'UPCitemdb error:',
        error.message
      );
    }

    // External service error
    if (apiFailed) {
      return res.status(503).json({
        message:
          'Product details could not be retrieved. An external service may be unavailable or rate limited.'
      });
    }

    // Product not available in either database
    return res.json({
      found: false,
      type: 'barcode',

      productName: 'Product information unavailable',

      barcode: code,

      description:
        'The barcode was decoded successfully, but no matching product was found in the external databases.',

      source: 'Barcode decoding'
    });
  }
);

module.exports = router;