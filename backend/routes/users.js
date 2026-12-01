const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');

// Import the controller functions (to be implemented)
const {
  getUsers,
  getUserById,
  updateUser,
  deleteUser
} = require('../controllers/userController');

// Routes
router.get('/', protect, getUsers);
router.get('/:id', protect, getUserById);
router.put('/:id', protect, updateUser);
router.delete('/:id', protect, deleteUser);

module.exports = router;
