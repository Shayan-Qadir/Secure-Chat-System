const express = require('express');
const router = express.Router();
const { 
  register, 
  login, 
  getMe,
  setup2FA,
  verify2FA
} = require('../controllers/authController');
const { protect } = require('../middleware/auth');

// Public routes
router.post('/register', register);
router.post('/login', login);

// Protected routes
router.get('/me', protect, getMe);
router.post('/setup-2fa', protect, setup2FA);
router.post('/verify-2fa', protect, verify2FA);

module.exports = router;
