const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);

require('dotenv').config();
const mongoose = require('mongoose');
const Batch = require('./models/Batch');

async function main() {
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is missing in .env');
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log('MongoDB connected successfully');
  await Batch.init();

  const demo = {
    productId: 'DEMO001',
    productName: 'Premium Natural Honey',
    barcode: '2000000000015',
    batchFirst3: '123',
    brand: 'Demo Naturals',
    manufacturer: 'Demo Foods Pvt. Ltd.',
    fssaiLicenseNumber: '00000000000000',
    factoryAddress: 'Demo unit, New Delhi, India',
    quantity: '500g',
    country: 'India',
    isDemo: true
  };

  await Batch.updateOne(
    { barcode: demo.barcode, batchFirst3: demo.batchFirst3, isDemo: true },
    { $set: demo },
    { upsert: true, runValidators: true }
  );

  console.log('Demo ready: barcode 2000000000015, first 3 digits 123');
}

main()
  .catch(err => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
