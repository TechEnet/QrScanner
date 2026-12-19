const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const app = express();
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('Configure a strong JWT_SECRET');
if (!process.env.MONGO_URI) throw new Error('Configure MONGO_URI');
// Set only to the verified number of trusted proxy hops in production.
if (process.env.TRUST_PROXY_HOPS) {
  const hops = Number(process.env.TRUST_PROXY_HOPS);
  if (!Number.isSafeInteger(hops) || hops < 1) throw new Error('Invalid TRUST_PROXY_HOPS');
  app.set('trust proxy', hops);
}
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Cache-Control', 'no-store');
  next();
});
const allowedOrigins = [...new Set([
  ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:5174'] : []),
  'https://epantryscanner.vercel.app',
  ...(process.env.CLIENT_URL || '').split(',').map(url => url.trim().replace(/\/+$/, '')).filter(Boolean)
])];
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '10kb' }));
const lookupLimit = rateLimit({ windowMs: 60000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests. Try again shortly.' } });
app.get('/', (req, res) => res.json({ message: 'QR Scanner API running' }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/product', lookupLimit, require('./routes/product'));
app.use('/api/batch', lookupLimit, require('./routes/batch'));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error(err.message);
  res.status(err.status || 500).json({ message: 'Request failed.' });
});
mongoose.connect(process.env.MONGO_URI).then(() => {
  console.log('MongoDB connected successfully');
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, '0.0.0.0', () => console.log(`Backend running on port ${PORT}`));
}).catch(err => { console.error('MongoDB connection failed:', err.message); process.exit(1); });
