// Jest loads this file before every test file (configured under "jest" > "setupFiles" in package.json).
//
// Tests ALWAYS use a separate database and a test-only secret, so they can never
// touch real data and never depend on the values in server/.env.
// (dotenv never overwrites variables that already exist, so these values win.)
process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/krikbuzz_test';
process.env.JWT_SECRET = 'jest-only-secret-do-not-use-anywhere-else';
