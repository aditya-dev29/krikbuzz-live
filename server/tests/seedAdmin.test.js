const bcrypt = require('bcrypt');
const request = require('supertest');

const app = require('../server');
const User = require('../models/User');
const seedAdmin = require('../scripts/seedAdmin');
const { connectTestDatabase, clearTestDatabase, closeTestDatabase } = require('./db');

const ADMIN_EMAIL = 'owner@example.com';
const FIRST_PASSWORD = 'first-password';
const SECOND_PASSWORD = 'second-password';

// Remember the real values so they can be restored when the tests are done
const originalAdminEmail = process.env.ADMIN_EMAIL;
const originalAdminPassword = process.env.ADMIN_PASSWORD;

async function fetchAdmin() {
  return User.findOne({ email: ADMIN_EMAIL }).select('+passwordHash');
}

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  process.env.ADMIN_EMAIL = ADMIN_EMAIL;
  process.env.ADMIN_PASSWORD = FIRST_PASSWORD;
});

afterAll(async () => {
  process.env.ADMIN_EMAIL = originalAdminEmail;
  process.env.ADMIN_PASSWORD = originalAdminPassword;
  await closeTestDatabase();
});

describe('seedAdmin (scripts/seedAdmin.js)', () => {
  test('does nothing when ADMIN_EMAIL and ADMIN_PASSWORD are not set', async () => {
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;

    const result = await seedAdmin();

    expect(result).toBeNull();
    expect(await User.countDocuments()).toBe(0);
  });

  test('refuses a password shorter than 6 characters instead of creating a weak admin', async () => {
    process.env.ADMIN_PASSWORD = 'abc';

    await expect(seedAdmin()).rejects.toThrow('Admin not seeded');
    expect(await User.countDocuments()).toBe(0);
  });

  test('creates an admin whose password is stored as a bcrypt hash', async () => {
    await seedAdmin();

    const admin = await fetchAdmin();
    expect(admin.role).toBe('admin');
    expect(admin.passwordHash).not.toBe(FIRST_PASSWORD);
    expect(await bcrypt.compare(FIRST_PASSWORD, admin.passwordHash)).toBe(true);
  });

  test('does not reset the password of an admin that already exists', async () => {
    await seedAdmin();
    const hashBefore = (await fetchAdmin()).passwordHash;

    // Someone changed ADMIN_PASSWORD in .env and the server restarted...
    process.env.ADMIN_PASSWORD = SECOND_PASSWORD;
    await seedAdmin();

    // ...but the existing admin keeps its original password
    const hashAfter = (await fetchAdmin()).passwordHash;
    expect(hashAfter).toBe(hashBefore);

    const oldPassword = await request(app).post('/api/auth/login').send({ email: ADMIN_EMAIL, password: FIRST_PASSWORD });
    expect(oldPassword.status).toBe(200);

    const newPassword = await request(app).post('/api/auth/login').send({ email: ADMIN_EMAIL, password: SECOND_PASSWORD });
    expect(newPassword.status).toBe(401);
  });

  test('creates only one admin even when it runs many times', async () => {
    await seedAdmin();
    await seedAdmin();
    await seedAdmin();

    expect(await User.countDocuments({ role: 'admin' })).toBe(1);
  });

  test('promotes a fan that used the admin email and gives it the new password', async () => {
    // Somebody signed up as a fan with this email before the admin was created
    await request(app)
      .post('/api/auth/signup')
      .send({ name: 'Early Fan', email: ADMIN_EMAIL, password: 'fan-password' });

    await seedAdmin();

    const admin = await fetchAdmin();
    expect(admin.role).toBe('admin');
    expect(await User.countDocuments({ email: ADMIN_EMAIL })).toBe(1);

    // The old fan password must stop working
    const oldPassword = await request(app).post('/api/auth/login').send({ email: ADMIN_EMAIL, password: 'fan-password' });
    expect(oldPassword.status).toBe(401);

    const newPassword = await request(app).post('/api/auth/login').send({ email: ADMIN_EMAIL, password: FIRST_PASSWORD });
    expect(newPassword.status).toBe(200);
  });
});
