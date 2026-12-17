const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);

require('dotenv').config();

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();

if (
  !process.env.JWT_SECRET ||
  process.env.JWT_SECRET.length < 32
) {
  throw new Error('Configure a strong JWT_SECRET');
}

const allowedOrigins = [
  'http://localhost:5174',
  'https://qr-scanner-blond-eight.vercel.app',

  ...(process.env.CLIENT_URL || '')
    .split(',')
    .map(url => url.trim().replace(/\/+$/, ''))
    .filter(Boolean)
];

app.use(cors({
  origin: [...new Set(allowedOrigins)]
}));

app.use(express.json({ limit: '10kb' }));

// Health check
app.get('/', (req, res) => {
  res.json({
    message: 'QR Scanner API running'
  });
});

// API routes
app.use('/api/auth', require('./routes/auth'));

app.use('/api/product', require('./routes/product'));

app.use('/api/batch', require('./routes/batch'));

// Error handler
app.use((err, req, res, next) => {
  console.error(err.message);

  res.status(err.status || 500).json({
    message: 'Request failed.'
  });
});

// Database connection
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('MongoDB connected successfully');

    const PORT = process.env.PORT || 5000;

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Backend running on port ${PORT}`);
      console.log('Allowed origins:', allowedOrigins);
    });
  })
  .catch(err => {
    console.error(
      'MongoDB connection failed:',
      err.message
    );

    process.exit(1);
  });