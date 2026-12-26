const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { validateSignup, validateLogin } = require('../utils/validate');

// How slow bcrypt is on purpose (10 is the recommended default: safe and fast enough)
const SALT_ROUNDS = 10;
// How long a login token stays valid
const TOKEN_EXPIRES_IN = '7d';

// Only the fields that are safe to send to the browser. passwordHash is never included.
function toPublicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    totalPoints: user.totalPoints,
    createdAt: user.createdAt,
  };
}

// The token holds the user id and role, signed with JWT_SECRET so that nobody can change them.
function signToken(user) {
  return jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: TOKEN_EXPIRES_IN,
  });
}

// POST /api/auth/signup  ->  { token, user }
async function signup(req, res, next) {
  try {
    // Only these three fields are read. A "role" sent by the client is ignored:
    // everybody who signs up in the app becomes a fan.
    const { name, email, password } = req.body || {};

    const validationError = validateSignup(name, email, password);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const cleanEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(409).json({ error: 'Email is already registered' });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const user = await User.create({
      name: name.trim(),
      email: cleanEmail,
      passwordHash,
      role: 'fan',
    });

    return res.status(200).json({ token: signToken(user), user: toPublicUser(user) });
  } catch (err) {
    // Code 11000 means MongoDB's unique index refused a duplicate email
    // (possible if two signups with the same email happen at exactly the same time).
    if (err && err.code === 11000) {
      return res.status(409).json({ error: 'Email is already registered' });
    }
    return next(err);
  }
}

// POST /api/auth/login  ->  { token, user }
async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};

    const validationError = validateLogin(email, password);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    // .select('+passwordHash') asks for the hash even though the schema hides it by default
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash');

    // The same message is used for "unknown email" and "wrong password",
    // so nobody can find out which email addresses are registered.
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    return res.status(200).json({ token: signToken(user), user: toPublicUser(user) });
  } catch (err) {
    return next(err);
  }
}

// GET /api/auth/me  ->  { user }   (authMiddleware has already checked the token and filled in req.user)
function me(req, res) {
  return res.status(200).json({ user: toPublicUser(req.user) });
}

module.exports = { signup, login, me, toPublicUser };
