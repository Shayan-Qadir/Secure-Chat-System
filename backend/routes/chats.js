const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');

// Import the controller functions (to be implemented)
const {
  getMessages,
  sendMessage,
  deleteMessage
} = require('../controllers/chatController');

// Routes
router.get('/:userId', protect, getMessages);
router.post('/:userId', protect, sendMessage);
router.delete('/:messageId', protect, deleteMessage);

module.exports = router;
