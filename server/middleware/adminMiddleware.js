// Must run AFTER authMiddleware, so req.user is already filled in from the database.
// Lets admin users through and answers everybody else with 403 "Forbidden".
module.exports = function adminMiddleware(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  return next();
};
