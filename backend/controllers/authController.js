const crypto = require('crypto');
const User = require('../models/User');
const speakeasy = require('speakeasy');
const qrcode = require('qrcode');

// The E2EE public key must be a real ECDH P-256 key (base64 SPKI), as made by the
// browser's Web Crypto. Anything else would make every chat with this user fail.
const isValidPublicKey = (publicKey) => {
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails.namedCurve === 'prime256v1';
  } catch {
    return false;
  }
};

// @desc    Register user
// @route   POST /api/auth/register
// @access  Public
exports.register = async (req, res, next) => {
  try {
    const { username, email, password, publicKey } = req.body;

    // Validate inputs
    if (!username || !email || !password || !publicKey) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields'
      });
    }

    if (typeof publicKey !== 'string' || !isValidPublicKey(publicKey)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid encryption public key'
      });
    }

    // Check if user already exists
    const existingUser = await User.findOne({ 
      $or: [{ email }, { username }] 
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'User already exists with that email or username'
      });
    }

    // Create user
    const user = await User.create({
      username,
      email,
      password,
      publicKey
    });

    // Generate JWT token
    sendTokenResponse(user, 201, res);
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({
        success: false,
        message: Object.values(err.errors).map(e => e.message).join(', ')
      });
    }
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
exports.login = async (req, res, next) => {
  try {
    const { email, password, token } = req.body;

    // Validate inputs
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password'
      });
    }

    // Check for user
    const user = await User.findOne({ email }).select('+password +twoFactorSecret');
    
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    // Check if password matches
    const isMatch = await user.matchPassword(password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    // Check if 2FA is enabled
    if (user.twoFactorEnabled) {
      // If token is not provided, require 2FA
      if (!token) {
        return res.status(200).json({
          success: true,
          message: '2FA required',
          require2FA: true
        });
      }

      // Verify token
      const verified = speakeasy.totp.verify({
        secret: user.twoFactorSecret,
        encoding: 'base32',
        token: token,
        window: 1 // also accept the previous/next 30 s code (typing delay, clock drift)
      });

      if (!verified) {
        return res.status(401).json({
          success: false,
          message: 'Invalid 2FA token'
        });
      }
    }

    // Generate JWT token
    sendTokenResponse(user, 200, res);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// @desc    Setup 2FA
// @route   POST /api/auth/setup-2fa
// @access  Private
exports.setup2FA = async (req, res, next) => {
  try {
    // Generate secret
    const secret = speakeasy.generateSecret({
      name: `SecureChat:${req.user.email}`
    });

    // Save secret to user
    req.user.twoFactorSecret = secret.base32;
    await req.user.save();

    // Generate QR code
    const qrCodeUrl = await qrcode.toDataURL(secret.otpauth_url);

    res.status(200).json({
      success: true,
      secret: secret.base32,
      qrCode: qrCodeUrl
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// @desc    Verify and Enable 2FA
// @route   POST /api/auth/verify-2fa
// @access  Private
exports.verify2FA = async (req, res, next) => {
  try {
    const { token } = req.body;
    const user = await User.findById(req.user._id).select('+twoFactorSecret');

    // Verify token
    const verified = speakeasy.totp.verify({
      secret: user.twoFactorSecret,
      encoding: 'base32',
      token: token,
      window: 1 // also accept the previous/next 30 s code (typing delay, clock drift)
    });

    if (!verified) {
      return res.status(400).json({
        success: false,
        message: 'Invalid token'
      });
    }

    // Enable 2FA
    user.twoFactorEnabled = true;
    await user.save();

    res.status(200).json({
      success: true,
      message: '2FA has been enabled'
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// @desc    Get current logged in user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);

    res.status(200).json({
      success: true,
      data: user
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// @desc    Publish this browser's E2EE public key (new browser, or an account made
//          before real keys existed). The private key never reaches the server.
// @route   PUT /api/auth/public-key
// @access  Private
exports.updatePublicKey = async (req, res) => {
  try {
    const { publicKey } = req.body;
    if (typeof publicKey !== 'string' || !isValidPublicKey(publicKey)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid encryption public key'
      });
    }
    await User.findByIdAndUpdate(req.user.id, { publicKey });
    res.status(200).json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Helper function to get token from model, create cookie and send response
const sendTokenResponse = (user, statusCode, res) => {
  // Create token
  const token = user.getSignedJwtToken();

  res.status(statusCode).json({
    success: true,
    token,
    user: {
      id: user._id,
      username: user.username,
      email: user.email,
      publicKey: user.publicKey,
      twoFactorEnabled: user.twoFactorEnabled
    }
  });
};
