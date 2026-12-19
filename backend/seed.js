require('dotenv').config();
const mongoose = require('mongoose');
const Batch = require('./models/Batch');
async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  await Batch.init();
  const demo = { productId: 'DEMO001', productName: 'Premium Natural Honey', barcode: '2000000000015', batchFirst3: '123', brand: 'Demo Naturals', manufacturer: 'Demo Foods Pvt. Ltd.', fssaiLicenseNumber: '00000000000000', factoryAddress: 'Demo unit, New Delhi, India', quantity: '500g', country: 'India', isDemo: true };
  await Batch.updateOne({ barcode: demo.barcode, batchFirst3: demo.batchFirst3, isDemo: true }, { $set: demo }, { upsert: true, runValidators: true });
  console.log('Demo ready: barcode 2000000000015, first 3 digits 123');
}
main().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
