// Creates the admin account from ADMIN_EMAIL and ADMIN_PASSWORD in server/.env.
//
// Run it by hand:   npm run seed-admin
// It also runs automatically every time the server starts (see server.js).
//
// Rules:
//   - There is no default admin and no default password.
//     If ADMIN_EMAIL or ADMIN_PASSWORD is missing, nothing happens.
//   - If the admin already exists, its password is left exactly as it is,
//     even when ADMIN_PASSWORD in .env has changed since.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const bcrypt = require('bcrypt');
const User = require('../models/User');
const { isValidEmail, isValidPassword } = require('../utils/validate');

async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';

  if (!email && !password) {
    console.log('Admin not seeded: ADMIN_EMAIL and ADMIN_PASSWORD are not set in .env');
    return null;
  }

  if (!isValidEmail(email) || !isValidPassword(password)) {
    throw new Error(
      'Admin not seeded: ADMIN_EMAIL must be a valid email and ADMIN_PASSWORD must be 6 to 72 characters',
    );
  }

  const existing = await User.findOne({ email });

  if (!existing) {
    // Case 1: no user with this email yet -> create the admin
    const passwordHash = await bcrypt.hash(password, 10);
    const admin = await User.create({ name: 'Admin', email, passwordHash, role: 'admin' });
    console.log('Admin account created');
    return admin;
  }

  if (existing.role === 'admin') {
    // Case 2: the admin already exists -> do not touch it
    console.log('Admin account already exists - password left unchanged');
    return existing;
  }

  // Case 3: a fan signed up with this email before the admin was created.
  // Turn that account into the admin and set the new password,
  // so only someone who knows ADMIN_PASSWORD can use it.
  existing.role = 'admin';
  existing.passwordHash = await bcrypt.hash(password, 10);
  await existing.save();
  console.log('Existing fan account promoted to admin');
  return existing;
}

// Only run when started directly from the terminal (`npm run seed-admin`).
// The server imports the function above instead, without running this block.
if (require.main === module) {
  const { connectDB, closeDB } = require('../config/db');

  (async () => {
    try {
      await connectDB();
      await seedAdmin();
    } catch (err) {
      console.error('Admin seed failed');
      process.exitCode = 1;
    } finally {
      await closeDB();
    }
  })();
}

module.exports = seedAdmin;

