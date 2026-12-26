const mongoose = require('mongoose');

// Helpers that manage the test database for all test files.

// Safety net: refuse to clear anything that is not a test database.
function assertTestDatabase() {
  if (!mongoose.connection.name.endsWith('_test')) {
    throw new Error(
      `Refusing to run tests on database "${mongoose.connection.name}" (its name must end with _test)`,
    );
  }
}

async function connectTestDatabase() {
  await mongoose.connect(process.env.MONGO_URI);
  assertTestDatabase();

  // Build the indexes (unique email, ...) exactly like the real server does
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

// Removes every document, so each test starts from an empty database
async function clearTestDatabase() {
  assertTestDatabase();
  await Promise.all(
    Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})),
  );
}

async function closeTestDatabase() {
  await mongoose.disconnect();
}

module.exports = { connectTestDatabase, clearTestDatabase, closeTestDatabase };
