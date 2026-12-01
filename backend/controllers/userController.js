const User = require('../models/User');
const { DB_TYPE } = require('../config/db');

// @desc    Get all users
// @route   GET /api/users
// @access  Private
exports.getUsers = async (req, res) => {
  try {
    let users;
    
    if (DB_TYPE === 'json') {
      // If using JSON file storage
      const db = req.app.get('db');
      users = db.connection.users.data.users.map(user => ({
        _id: user._id,
        username: user.username,
        email: user.email,
        publicKey: user.publicKey,
        twoFactorEnabled: user.twoFactorEnabled,
        createdAt: user.createdAt
      }));
    } else {
      // If using MongoDB or SQLite
      users = await User.find().select('-password -twoFactorSecret');
    }
    
    res.status(200).json({
      success: true,
      count: users.length,
      data: users
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// @desc    Get single user
// @route   GET /api/users/:id
// @access  Private
exports.getUserById = async (req, res) => {
  try {
    let user;
    
    if (DB_TYPE === 'json') {
      // If using JSON file storage
      const db = req.app.get('db');
      user = db.connection.users.data.users.find(user => user._id.toString() === req.params.id);
      
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }
      
      // Remove sensitive fields
      const { password, twoFactorSecret, ...userWithoutSensitiveData } = user;
      user = userWithoutSensitiveData;
    } else {
      // If using MongoDB or SQLite
      user = await User.findById(req.params.id).select('-password -twoFactorSecret');
      
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }
    }
    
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

// @desc    Update user
// @route   PUT /api/users/:id
// @access  Private
exports.updateUser = async (req, res) => {
  try {
    // Check if user is updating their own profile
    if (req.params.id !== req.user.id.toString()) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to update this user'
      });
    }
    
    const { username, email } = req.body;
    
    // Fields to update
    const fieldsToUpdate = {};
    if (username) fieldsToUpdate.username = username;
    if (email) fieldsToUpdate.email = email;
    
    let user;
    
    if (DB_TYPE === 'json') {
      // If using JSON file storage
      const db = req.app.get('db');
      const userIndex = db.connection.users.data.users.findIndex(user => user._id.toString() === req.params.id);
      
      if (userIndex === -1) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }
      
      // Update user
      db.connection.users.data.users[userIndex] = {
        ...db.connection.users.data.users[userIndex],
        ...fieldsToUpdate,
        updatedAt: new Date()
      };
      
      await db.connection.users.write();
      user = db.connection.users.data.users[userIndex];
      
      // Remove sensitive fields
      const { password, twoFactorSecret, ...userWithoutSensitiveData } = user;
      user = userWithoutSensitiveData;
    } else {
      // If using MongoDB or SQLite
      user = await User.findByIdAndUpdate(req.params.id, fieldsToUpdate, {
        new: true,
        runValidators: true
      }).select('-password -twoFactorSecret');
      
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }
    }
    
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

// @desc    Delete user
// @route   DELETE /api/users/:id
// @access  Private
exports.deleteUser = async (req, res) => {
  try {
    // Check if user is deleting their own profile
    if (req.params.id !== req.user.id.toString()) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized to delete this user'
      });
    }
    
    let user;
    
    if (DB_TYPE === 'json') {
      // If using JSON file storage
      const db = req.app.get('db');
      const userIndex = db.connection.users.data.users.findIndex(user => user._id.toString() === req.params.id);
      
      if (userIndex === -1) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }
      
      // Remove user
      db.connection.users.data.users.splice(userIndex, 1);
      await db.connection.users.write();
    } else {
      // If using MongoDB or SQLite
      user = await User.findByIdAndDelete(req.params.id);
      
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }
    }
    
    res.status(200).json({
      success: true,
      data: {}
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};
