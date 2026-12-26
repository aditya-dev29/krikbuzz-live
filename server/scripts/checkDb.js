// Checks that MONGO_URI works and prints what it is connected to.
// It never prints the connection string or the password.
//
// Run it:   npm run check-db
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const { connectDB, closeDB } = require('../config/db');

(async () => {
  const startedAt = Date.now();
  try {
    await connectDB();

    const userCount = await mongoose.connection.db.collection('users').countDocuments();
    console.log(`Connection time: ${Date.now() - startedAt} ms`);
    console.log(`Database host: ${mongoose.connection.host}`);
    console.log(`Users in database: ${userCount}`);
    console.log('Database check passed.');
  } catch (err) {
    console.error('Database check FAILED:');
    process.exitCode = 1;
  } finally {
    await closeDB();
  }
})();

