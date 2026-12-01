const Message = require('../models/Message');
const { DB_TYPE } = require('../config/db');
const mongoose = require('mongoose');

// @desc    Get messages between current user and another user
// @route   GET /api/chats/:userId
// @access  Private
exports.getMessages = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const otherUserId = req.params.userId;
    
    let messages;
    
    if (DB_TYPE === 'json') {
      // If using JSON file storage
      const db = req.app.get('db');
      
      // Get messages where current user is sender or receiver
      messages = db.connection.messages.data.messages.filter(
        msg => (msg.sender === currentUserId && msg.receiver === otherUserId) || 
               (msg.sender === otherUserId && msg.receiver === currentUserId)
      );
      
      // Sort by timestamp
      messages.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    } else {
      // If using MongoDB or SQLite
      messages = await Message.find({
        $or: [
          { sender: currentUserId, receiver: otherUserId },
          { sender: otherUserId, receiver: currentUserId }
        ]
      }).sort('createdAt');
    }
    
    res.status(200).json({
      success: true,
      count: messages.length,
      messages
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// @desc    Send a message to another user
// @route   POST /api/chats/:userId
// @access  Private
exports.sendMessage = async (req, res) => {
  try {
    const { content, iv, signature, expiresAt } = req.body;
    
    if (!content || !iv || !signature) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields'
      });
    }
    
    const messageData = {
      sender: req.user.id,
      receiver: req.params.userId,
      content,
      iv,
      signature,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      createdAt: new Date()
    };
    
    let message;
    
    if (DB_TYPE === 'json') {
      // If using JSON file storage
      const db = req.app.get('db');
      
      // Generate a unique ID
      messageData._id = new mongoose.Types.ObjectId().toString();
      
      // Add message to database
      db.connection.messages.data.messages.push(messageData);
      await db.connection.messages.write();
      
      message = messageData;
    } else {
      // If using MongoDB or SQLite
      message = await Message.create(messageData);
    }
    
    res.status(201).json({
      success: true,
      data: message
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// @desc    Delete a message
// @route   DELETE /api/chats/:messageId
// @access  Private
exports.deleteMessage = async (req, res) => {
  try {
    const messageId = req.params.messageId;
    
    if (DB_TYPE === 'json') {
      // If using JSON file storage
      const db = req.app.get('db');
      
      // Find message index
      const messageIndex = db.connection.messages.data.messages.findIndex(
        msg => msg._id === messageId && msg.sender === req.user.id
      );
      
      if (messageIndex === -1) {
        return res.status(404).json({
          success: false,
          message: 'Message not found or not authorized to delete'
        });
      }
      
      // Remove message
      db.connection.messages.data.messages.splice(messageIndex, 1);
      await db.connection.messages.write();
    } else {
      // If using MongoDB or SQLite
      const message = await Message.findById(messageId);
      
      if (!message) {
        return res.status(404).json({
          success: false,
          message: 'Message not found'
        });
      }
      
      // Check message owner
      if (message.sender.toString() !== req.user.id) {
        return res.status(401).json({
          success: false,
          message: 'Not authorized to delete this message'
        });
      }
      
      await Message.findByIdAndDelete(messageId);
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
