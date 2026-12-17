const express = require('express');
const jwt = require('jsonwebtoken');
const Batch = require('../models/Batch');

const router = express.Router();

const FOOD_API =
  process.env.OPEN_FOOD_FACTS_API ||
  'https://world.openfoodfacts.org/api/v2/product';

const UPC_API =
  process.env.UPC_ITEM_DB_API ||
  'https://api.upcitemdb.com/prod/trial/lookup';

// ========================================
// JWT VERIFICATION
// ========================================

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

// ========================================
// PRODUCT CACHE
// ========================================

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

// ========================================
// RATE LIMIT
// ========================================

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

// ========================================
// REGISTERED PRODUCT QR
// ========================================

function extractProductId(code) {
  // Direct registered product ID
  if (/^[A-Za-z0-9_-]{1,100}$/.test(code)) {
    if (!/^\d+$/.test(code)) {
      return code;
    }
  }

  // Product-specific QR URL
  try {
    const url = new URL(code);

    const allowedOrigins = [
      'https://qr-scanner-blond-eight.vercel.app',
      'http://localhost:5174',

      ...(process.env.CLIENT_URL || '')
        .split(',')
        .map(value =>
          value.trim().replace(/\/+$/, '')
        )
        .filter(Boolean)
    ];

    if (!allowedOrigins.includes(url.origin)) {
      return null;
    }

    const productId = url.searchParams.get('id');

    if (
      productId &&
      /^[A-Za-z0-9_-]{1,100}$/.test(productId)
    ) {
      return productId;
    }

  } catch {
    // Not a URL
  }

  return null;
}

// ========================================
// MONGODB REGISTERED PRODUCT LOOKUP
// ========================================

async function searchRegisteredProduct(code) {
  const productId = extractProductId(code);

  const query = productId
    ? { productId }
    : { barcode: code };

  const products = await Batch.find(query)
    .select(
      'productId productName barcode brand quantity image isDemo'
    )
    .limit(2)
    .lean();

  if (!products.length) {
    return null;
  }

  const item = products[0];

  if (
    products.some(
      product => product.productId !== item.productId
    )
  ) {
    return {
      found: false,
      type: 'barcode',
      barcode: code,
      productName: 'Multiple products found',
      description:
        'Please scan the product-specific QR code.'
    };
  }

  return {
    found: true,
    type: 'registered',

    productId: item.productId,

    productName:
      item.productName || 'Unknown product',

    barcode: item.barcode || '',
    brand: item.brand || '',
    quantity: item.quantity || '',
    image: item.image || '',

    isDemo: item.isDemo === true,

    batchLookupAvailable: true,

    manufacturer: null,
    manufacturingLocation: null,
    factoryAddress: null,

    batchNumber: null,
    manufacturingDate: null,
    expiryDate: null,

    description:
      'Enter the last 4 digits of the batch number to view manufacturing details.',

    source: 'Registered product'
  };
}

// ========================================
// OPEN FOOD FACTS API
// ========================================

async function searchFoodProduct(code) {
  const fields = [
    'product_name',
    'product_name_en',
    'brands',
    'categories',
    'quantity',
    'ingredients_text',
    'countries',
    'manufacturing_places',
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

    manufacturingLocation:
      item.manufacturing_places || '',

    factoryAddress: '',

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

    batchLookupAvailable: false,

    source: 'Open Food Facts'
  };
}

// ========================================
// UPCITEMDB API
// ========================================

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

    manufacturingLocation: '',

    factoryAddress: '',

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

    batchLookupAvailable: false,

    source: 'UPCitemdb'
  };
}

// ========================================
// EMBEDDED QR DATA DECODING
// ========================================

function cleanText(value) {
  if (typeof value === 'string') {
    return value.trim().slice(0, 2048);
  }

  if (typeof value === 'number') {
    return String(value);
  }

  return '';
}

function decodeRawData(code) {
  let decodedData = null;

  try {
    decodedData = JSON.parse(code);
  } catch {
    // Plain text or URL
  }

  if (
    decodedData &&
    typeof decodedData === 'object' &&
    !Array.isArray(decodedData)
  ) {
    const item = decodedData;

    const productName = cleanText(
      item.productName ||
      item.product_name ||
      item.name
    );

    const manufacturer = cleanText(
      item.manufacturer ||
      item.manufacturedBy ||
      item.manufacturerName
    );

    const batchNumber = cleanText(
      item.batchNumber ||
      item.batch ||
      item.batchNo ||
      item.lot
    );

    if (productName || manufacturer || batchNumber) {
      return {
        found: null,

        type: 'raw',

        productName:
          productName || 'Scanned product information',

        barcode: cleanText(
          item.barcode || item.gtin
        ),

        brand: cleanText(item.brand),

        manufacturer,

        manufacturingLocation: cleanText(
          item.manufacturingLocation ||
          item.manufacturedAt ||
          item.location
        ),

        factoryAddress: cleanText(
          item.factoryAddress ||
          item.address
        ),

        batchNumber,

        manufacturingDate: cleanText(
          item.manufacturingDate ||
          item.mfgDate
        ),

        expiryDate: cleanText(
          item.expiryDate ||
          item.expDate
        ),

        country: cleanText(item.country),

        quantity: cleanText(item.quantity),

        description: cleanText(item.description),

        image: '',

        batchLookupAvailable: false,

        rawData: code,

        decodedData,

        source: 'Embedded QR data',

        dataVerified: false
      };
    }
  }

  // Normal QR text or URL
  return {
    found: null,

    type: 'raw',

    productName: 'Decoded code information',

    rawData: code,

    decodedData,

    batchLookupAvailable: false,

    source: 'Direct code decoding',

    description:
      'Information encoded in the scanned code.'
  };
}

// ========================================
// MAIN PRODUCT LOOKUP ENDPOINT
// ========================================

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

    console.log(
      'Product code received:',
      code.length,
      'characters'
    );

    // ====================================
    // STEP 1: CHECK MONGODB
    // ====================================

    try {
      const registeredProduct =
        await searchRegisteredProduct(code);

      if (registeredProduct) {
        return res.json(registeredProduct);
      }

    } catch (error) {
      console.error(
        'MongoDB product lookup error:',
        error.message
      );

      return res.status(503).json({
        message:
          'Product lookup temporarily unavailable.'
      });
    }

    // ====================================
    // STEP 2: CHECK BARCODE FORMAT
    // ====================================

    const isBarcode =
      /^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code);

    // Decode embedded QR information
    if (!isBarcode) {
      return res.json(decodeRawData(code));
    }

    // ====================================
    // STEP 3: CHECK CACHE
    // ====================================

    const cachedProduct = getCachedProduct(code);

    if (cachedProduct) {
      return res.json(cachedProduct);
    }

    let apiFailed = false;

    // ====================================
    // STEP 4: OPEN FOOD FACTS
    // ====================================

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

    // ====================================
    // STEP 5: UPCITEMDB
    // ====================================

    try {
      const product =
        await searchGeneralProduct(code);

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

    // ====================================
    // STEP 6: SERVICE ERROR
    // ====================================

    if (apiFailed) {
      return res.status(503).json({
        message:
          'Product details could not be retrieved. Please try again later.'
      });
    }

    // ====================================
    // STEP 7: PRODUCT NOT FOUND
    // ====================================

    return res.json({
      found: false,

      type: 'barcode',

      productName: 'Product information unavailable',

      barcode: code,

      batchLookupAvailable: false,

      description:
        'No matching product information was found.',

      source: 'Barcode decoding'
    });
  }
);

module.exports = router;