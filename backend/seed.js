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
    barcode: '2000000000015',
    batchFirst3: '123',
    manufacturer: 'Demo Foods Pvt. Ltd.',
    fssaiLicenseNumber: '00000000000000',
    factoryAddress: 'Demo unit, New Delhi, India',
    isDemo: true
  };

  await Batch.updateOne(
    { barcode: demo.barcode, batchFirst3: demo.batchFirst3, isDemo: true },
    { $set: demo, $unset: { productId: 1, productName: 1, brand: 1, quantity: 1, country: 1, image: 1, description: 1 } },
    { upsert: true, runValidators: true, strict: false }
  );

  console.log('Demo ready: barcode 2000000000015, first 3 digits 123');
}

main()
  .catch(err => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
