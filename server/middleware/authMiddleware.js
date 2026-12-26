const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Checks the "Authorization: Bearer <token>" header.
// If the token is valid it puts the user on req.user, so every route after this
// middleware can simply use req.user. If not, it answers with 401 and the route never runs.
module.exports = async function authMiddleware(req, res, next) {
  try {
    const header = req.headers.authorization || '';

    // Expected format: two parts - the word "Bearer" and the token
    const [scheme, token] = header.split(' ');
    if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    let payload;
    try {
      // jwt.verify checks the signature and the expiry date. It throws when something is wrong.
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    // Load the user from the database. Everything the route knows about the user
    // comes from here, never from what the client says.
    const user = await User.findById(payload.id);
    if (!user) {
      return res.status(401).json({ error: 'User no longer exists' });
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
};
