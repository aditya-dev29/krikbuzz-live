const bcrypt = require('bcrypt');
const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const app = require('../server');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');
const { connectTestDatabase, clearTestDatabase, closeTestDatabase } = require('./db');

const VALID_SIGNUP = { name: 'Ravi Kumar', email: 'ravi@example.com', password: 'secret123' };

// Signs a user up and returns the response body ({ token, user })
async function signupUser(overrides = {}) {
  const response = await request(app).post('/api/auth/signup').send({ ...VALID_SIGNUP, ...overrides });
  return response.body;
}

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
});

afterAll(async () => {
  await closeTestDatabase();
});

describe('POST /api/auth/signup', () => {
  test('creates a fan and returns { token, user } without the password hash', async () => {
    const response = await request(app).post('/api/auth/signup').send(VALID_SIGNUP);

    expect(response.status).toBe(200);
    expect(typeof response.body.token).toBe('string');
    expect(response.body.user).toMatchObject({
      name: 'Ravi Kumar',
      email: 'ravi@example.com',
      role: 'fan',
      totalPoints: 0,
    });
    expect(response.body.user.passwordHash).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
  });

  test('stores the password as a bcrypt hash, never as plain text', async () => {
    await signupUser();

    const stored = await User.findOne({ email: 'ravi@example.com' }).select('+passwordHash');
    expect(stored.passwordHash).not.toBe('secret123');
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$\d{2}\$/);
    expect(await bcrypt.compare('secret123', stored.passwordHash)).toBe(true);
    expect(await bcrypt.compare('wrong-password', stored.passwordHash)).toBe(false);
  });

  test('always creates a fan, even when the client sends role: "admin"', async () => {
    const body = await signupUser({ role: 'admin', totalPoints: 99999 });

    expect(body.user.role).toBe('fan');
    expect(body.user.totalPoints).toBe(0);
    const stored = await User.findOne({ email: 'ravi@example.com' });
    expect(stored.role).toBe('fan');
    expect(stored.totalPoints).toBe(0);
  });

  test('converts the email to lowercase', async () => {
    const body = await signupUser({ email: '  Ravi.Kumar@Example.COM ' });

    expect(body.user.email).toBe('ravi.kumar@example.com');
    expect(await User.countDocuments({ email: 'ravi.kumar@example.com' })).toBe(1);
  });

  test('returns 409 when the email is already registered', async () => {
    await signupUser();
    const response = await request(app).post('/api/auth/signup').send(VALID_SIGNUP);

    expect(response.status).toBe(409);
    expect(typeof response.body.error).toBe('string');
    expect(await User.countDocuments()).toBe(1);
  });

  test('returns 409 when only the letter case of the email differs', async () => {
    await signupUser();
    const response = await request(app)
      .post('/api/auth/signup')
      .send({ ...VALID_SIGNUP, email: 'RAVI@EXAMPLE.COM' });

    expect(response.status).toBe(409);
    expect(typeof response.body.error).toBe('string');
  });

  test.each([
    ['no name', { name: undefined }],
    ['a name that is too short', { name: 'A' }],
    ['a name that is not a string', { name: 12345 }],
    ['no email', { email: undefined }],
    ['an invalid email', { email: 'not-an-email' }],
    ['no password', { password: undefined }],
    ['a password shorter than 6 characters', { password: '12345' }],
    ['a password that is not a string', { password: 123456 }],
    ['a password longer than 72 characters', { password: 'x'.repeat(73) }],
  ])('returns 400 { error } for %s', async (_label, overrides) => {
    const response = await request(app).post('/api/auth/signup').send({ ...VALID_SIGNUP, ...overrides });

    expect(response.status).toBe(400);
    expect(typeof response.body.error).toBe('string');
    expect(await User.countDocuments()).toBe(0);
  });

  test('returns 400 { error } for an empty body', async () => {
    const response = await request(app).post('/api/auth/signup').send({});

    expect(response.status).toBe(400);
    expect(typeof response.body.error).toBe('string');
  });

  test('returns 400 { error } for a body that is not valid JSON', async () => {
    const response = await request(app).post('/api/auth/signup').type('json').send('{ "name": "Ravi", ');

    expect(response.status).toBe(400);
    expect(typeof response.body.error).toBe('string');
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await signupUser();
  });

  test('returns 200 with { token, user } for the right email and password', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ravi@example.com', password: 'secret123' });

    expect(response.status).toBe(200);
    expect(typeof response.body.token).toBe('string');
    expect(response.body.user).toMatchObject({ email: 'ravi@example.com', role: 'fan' });
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
  });

  test('ignores letter case and spaces in the email', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: '  RAVI@EXAMPLE.COM ', password: 'secret123' });

    expect(response.status).toBe(200);
  });

  test('returns 401 { error } for a wrong password', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ravi@example.com', password: 'wrong-password' });

    expect(response.status).toBe(401);
    expect(typeof response.body.error).toBe('string');
  });

  test('returns 401 { error } for an email that is not registered', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'secret123' });

    expect(response.status).toBe(401);
    expect(typeof response.body.error).toBe('string');
  });

  test('uses the same message for a wrong password and an unknown email', async () => {
    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ravi@example.com', password: 'wrong-password' });
    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'secret123' });

    expect(wrongPassword.body.error).toBe(unknownEmail.body.error);
  });

  test.each([
    ['no email', { email: undefined }],
    ['an invalid email', { email: 'nope' }],
    ['no password', { password: undefined }],
    ['a password that is not a string', { password: 123456 }],
  ])('returns 400 { error } for %s', async (_label, overrides) => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ravi@example.com', password: 'secret123', ...overrides });

    expect(response.status).toBe(400);
    expect(typeof response.body.error).toBe('string');
  });
});

describe('GET /api/auth/me', () => {
  test('returns 401 { error } when there is no Authorization header', async () => {
    const response = await request(app).get('/api/auth/me');

    expect(response.status).toBe(401);
    expect(typeof response.body.error).toBe('string');
  });

  test.each([
    ['a token without the Bearer scheme', 'Token abc.def.ghi'],
    ['an empty token', 'Bearer '],
    ['a made-up token', 'Bearer abc.def.ghi'],
  ])('returns 401 for %s', async (_label, authorization) => {
    const response = await request(app).get('/api/auth/me').set('Authorization', authorization);

    expect(response.status).toBe(401);
    expect(typeof response.body.error).toBe('string');
  });

  test('returns 401 for a token that was signed with a different secret', async () => {
    const { user } = await signupUser();
    const forged = jwt.sign({ id: user.id, role: 'fan' }, 'a-different-secret');

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`);

    expect(response.status).toBe(401);
  });

  test('returns 401 for an expired token', async () => {
    const { user } = await signupUser();
    const expired = jwt.sign({ id: user.id, role: 'fan' }, process.env.JWT_SECRET, { expiresIn: '-1s' });

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`);

    expect(response.status).toBe(401);
  });

  test('returns 401 when the user of the token no longer exists', async () => {
    const { token } = await signupUser();
    await User.deleteMany({});

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(401);
  });

  test('returns the user for a valid token, without the password hash', async () => {
    const { token, user } = await signupUser();

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({ id: user.id, email: 'ravi@example.com', role: 'fan' });
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
  });

  test('takes the role from the database, not from what the token claims', async () => {
    const { user } = await signupUser();
    const tokenWithWrongRole = jwt.sign({ id: user.id, role: 'admin' }, process.env.JWT_SECRET);

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokenWithWrongRole}`);

    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe('fan');
  });

  test('the token from signup holds the user id and expires in the future', async () => {
    const { token, user } = await signupUser();

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    expect(decoded.id).toBe(user.id);
    expect(decoded.role).toBe('fan');
    expect(decoded.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });
});

describe('admin-only routes (authMiddleware + adminMiddleware)', () => {
  // The first real admin route arrives in Phase 3 (match simulation). To test the two
  // middlewares now, this small Express app protects one route with the same code the server uses.
  const guardedApp = express();
  guardedApp.get('/admin-only', authMiddleware, adminMiddleware, (req, res) => {
    res.json({ role: req.user.role });
  });

  let fanId;
  let fanToken;
  let adminToken;

  beforeEach(async () => {
    // Runs after the global beforeEach, so the users created here survive for this test
    const fan = await signupUser();
    fanId = fan.user.id;
    fanToken = fan.token;

    const passwordHash = await bcrypt.hash('adminpass', 10);
    const admin = await User.create({ name: 'Admin', email: 'admin@example.com', passwordHash, role: 'admin' });
    adminToken = jwt.sign({ id: admin._id, role: 'admin' }, process.env.JWT_SECRET);
  });

  test('returns 401 when no token is sent', async () => {
    const response = await request(guardedApp).get('/admin-only');

    expect(response.status).toBe(401);
    expect(typeof response.body.error).toBe('string');
  });

  test('returns 403 { error } for a fan token', async () => {
    const response = await request(guardedApp).get('/admin-only').set('Authorization', `Bearer ${fanToken}`);

    expect(response.status).toBe(403);
    expect(typeof response.body.error).toBe('string');
  });

  test('returns 200 for an admin token', async () => {
    const response = await request(guardedApp).get('/admin-only').set('Authorization', `Bearer ${adminToken}`);

    expect(response.status).toBe(200);
    expect(response.body.role).toBe('admin');
  });

  test('returns 403 for a fan whose token claims to be an admin', async () => {
    const tokenWithWrongRole = jwt.sign({ id: fanId, role: 'admin' }, process.env.JWT_SECRET);

    const response = await request(guardedApp).get('/admin-only').set('Authorization', `Bearer ${tokenWithWrongRole}`);

    expect(response.status).toBe(403);
  });
});
