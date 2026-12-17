const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);

require('dotenv').config();

const mongoose = require('mongoose');
const Batch = require('./models/Batch');

async function seed() {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    console.log('MongoDB connected');

    const dummyProduct = {
      productId: 'DEMO001',
      productName: 'Premium Natural Honey',
      barcode: '2000000000015',
      brand: 'Demo Naturals',

      manufacturer: 'Demo Foods Pvt. Ltd.',

      manufacturingLocation: 'New Delhi, India',

      factoryAddress: 'Demo Manufacturing Unit, New Delhi',

      batchNumber: 'BT20264821',
      batchLast4: '4821',

      manufacturingDate: new Date('2026-12-01'),

      expiryDate: new Date('2027-12-01'),

      country: 'India',

      quantity: '500 g',

      description: 'Sample product for testing.',

      image: '',

      isDemo: true
    };

    await Batch.findOneAndUpdate(
      {
        productId: dummyProduct.productId,
        batchNumber: dummyProduct.batchNumber
      },
      {
        $set: dummyProduct
      },
      {
        upsert: true,
        new: true,
        runValidators: true
      }
    );

    console.log('Dummy product inserted successfully');
    console.log('Product ID: DEMO001');
    console.log('Barcode: 2000000000015');
    console.log('Batch last 4 digits: 4821');

  } catch (error) {
    console.error('Seed error:', error.message);
    process.exitCode = 1;

  } finally {
    await mongoose.disconnect();
  }
}

seed();