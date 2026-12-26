const router = require('express').Router();
const authController = require('../controllers/authController');
const authMiddleware = require('../middleware/authMiddleware');

// These routes are mounted at /api/auth in server.js
router.post('/signup', authController.signup); // public - creates a fan account
router.post('/login', authController.login); // public - checks email + password
router.get('/me', authMiddleware, authController.me); // protected - needs "Authorization: Bearer <token>"

module.exports = router;
