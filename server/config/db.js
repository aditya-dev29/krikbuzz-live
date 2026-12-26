const mongoose = require('mongoose');

// Connects to MongoDB using MONGO_URI from .env.
// The same code works for a local server ("mongodb://127.0.0.1:27017/krikbuzz")
// and for Atlas ("mongodb+srv://user:password@cluster.mongodb.net/krikbuzz").
async function connectDB() {
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is not set. Add it to server/.env');
  }

  // Give up after 10 seconds instead of the default 30, so a wrong Atlas setup is reported quickly.
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

  // Make sure every index defined in the models exists (for example the unique index on email).
  // Safe to run on every start: MongoDB only creates indexes that are missing.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  // Log only the database name - never the connection string, because it contains the password.
  console.log(`MongoDB connected (database: ${mongoose.connection.name})`);
}

// Closes the connection (used by scripts and tests)
async function closeDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, closeDB };
