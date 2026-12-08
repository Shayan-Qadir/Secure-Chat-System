const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Message = require('../models/Message');

// Store online users and their socket IDs
const onlineUsers = new Map();

// Max length of the (encrypted, base64) message body per type
const MAX_CONTENT_LENGTH = {
  text: 20 * 1024,
  image: 4 * 1024 * 1024,
  audio: 4 * 1024 * 1024
};

// Store DH key exchanges in progress
const keyExchanges = new Map();

module.exports = (io, socket) => {
  // Authenticate the socket connection
  socket.on('authenticate', async (token) => {
    try {
      // Verify JWT token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id);
      
      if (!user) {
        socket.emit('error', 'Authentication failed');
        return socket.disconnect();
      }
      
      // Attach user data to socket
      socket.userId = user._id;
      socket.username = user.username;
      
      // Add user to online users
      onlineUsers.set(user._id.toString(), socket.id);
      
      // Notify others that user is online
      socket.broadcast.emit('userOnline', {
        userId: user._id,
        username: user.username
      });
      
      // Send current online users to the connected user
      const onlineUsersList = [];
      for (const [userId, socketId] of onlineUsers.entries()) {
        const onlineUser = await User.findById(userId).select('username publicKey');
        if (onlineUser) {
          onlineUsersList.push({
            id: onlineUser._id,
            username: onlineUser.username,
            publicKey: onlineUser.publicKey
          });
        }
      }
      
      socket.emit('onlineUsers', onlineUsersList);
      
      console.log(`User ${user.username} authenticated and connected`);
      
    } catch (error) {
      console.error('Socket authentication error:', error);
      socket.emit('error', 'Authentication failed');
      socket.disconnect();
    }
  });

  // Handle Diffie-Hellman key exchange initiation
  socket.on('initiateKeyExchange', async ({ receiverId, dhPublicKey }) => {
    try {
      const senderId = socket.userId.toString();
      const receiverSocketId = onlineUsers.get(receiverId);
      
      if (!receiverSocketId) {
        return socket.emit('error', 'User is offline');
      }
      
      // Store the key exchange information
      const exchangeId = `${senderId}-${receiverId}`;
      keyExchanges.set(exchangeId, {
        initiatorId: senderId,
        recipientId: receiverId,
        initiatorDhPublicKey: dhPublicKey,
        status: 'initiated'
      });
      
      // Send key exchange request to recipient
      io.to(receiverSocketId).emit('keyExchangeRequest', {
        userId: senderId,
        username: socket.username,
        dhPublicKey: dhPublicKey
      });
      
      console.log(`Key exchange initiated from ${socket.username} to ${receiverId}`);
      
    } catch (error) {
      console.error('Key exchange initiation error:', error);
      socket.emit('error', 'Failed to initiate key exchange');
    }
  });

  // Handle Diffie-Hellman key exchange response
  socket.on('keyExchangeResponse', async ({ initiatorId, dhPublicKey }) => {
    try {
      const recipientId = socket.userId.toString();
      const exchangeId = `${initiatorId}-${recipientId}`;
      const exchange = keyExchanges.get(exchangeId);
      
      if (!exchange) {
        return socket.emit('error', 'No pending key exchange found');
      }
      
      // Update key exchange status
      exchange.status = 'completed';
      exchange.recipientDhPublicKey = dhPublicKey;
      keyExchanges.set(exchangeId, exchange);
      
      // Send response back to initiator
      const initiatorSocketId = onlineUsers.get(initiatorId);
      if (initiatorSocketId) {
        io.to(initiatorSocketId).emit('keyExchangeCompleted', {
          userId: recipientId,
          dhPublicKey: dhPublicKey
        });
      }
      
      console.log(`Key exchange completed between ${initiatorId} and ${recipientId}`);
      
    } catch (error) {
      console.error('Key exchange response error:', error);
      socket.emit('error', 'Failed to complete key exchange');
    }
  });

  // Handle sending encrypted message
  // clientId: optional id chosen by the sender, echoed back so the client can tell
  // which of its pending messages was saved (messageSent) or rejected (messageFailed).
  socket.on('sendMessage', async ({ receiverId, encryptedMessage, iv, signature, expiryTime, type = 'text', clientId }) => {
    const fail = (msg) => {
      socket.emit('error', msg);
      socket.emit('messageFailed', { clientId, error: msg });
    };
    try {
      const senderId = socket.userId;
      if (!senderId) {
        return fail('Not authenticated');
      }
      if (!Object.hasOwn(MAX_CONTENT_LENGTH, type)) {
        return fail('Only text, image and voice messages are supported');
      }
      if (typeof encryptedMessage !== 'string' || encryptedMessage.length > MAX_CONTENT_LENGTH[type]) {
        const what = { text: 'Message is too long', image: 'Image is too large', audio: 'Voice message is too long' };
        return fail(what[type]);
      }
      if (typeof iv !== 'string' || iv.length > 64) {
        return fail('Missing encryption IV');
      }

      // Save message to database
      const message = await Message.create({
        sender: senderId,
        receiver: receiverId,
        type,
        content: encryptedMessage,
        iv: iv,
        signature: signature,
        expiresAt: expiryTime ? new Date(Date.now() + expiryTime * 1000) : null
      });
      
      // Send message to receiver if online
      const receiverSocketId = onlineUsers.get(receiverId);
      if (receiverSocketId) {
        io.to(receiverSocketId).emit('newMessage', {
          id: message._id,
          senderId,
          senderUsername: socket.username,
          type,
          encryptedMessage,
          iv,
          signature,
          timestamp: message.createdAt,
          expiresAt: message.expiresAt
        });
      }
      
      // Acknowledge message receipt
      socket.emit('messageSent', {
        id: message._id,
        clientId,
        receiverId,
        timestamp: message.createdAt
      });

    } catch (error) {
      console.error('Send message error:', error);
      fail('Failed to send message');
    }
  });

  // Handle message expiration
  socket.on('expireMessage', async ({ messageId }) => {
    try {
      const message = await Message.findById(messageId);
      
      if (!message || message.sender.toString() !== socket.userId.toString()) {
        return socket.emit('error', 'Message not found or not authorized');
      }
      
      // Set expiration to now
      message.expiresAt = new Date();
      await message.save();
      
      // Notify receiver if online
      const receiverSocketId = onlineUsers.get(message.receiver.toString());
      if (receiverSocketId) {
        io.to(receiverSocketId).emit('messageExpired', {
          messageId: message._id
        });
      }
      
      socket.emit('messageExpired', {
        messageId: message._id
      });
      
    } catch (error) {
      console.error('Expire message error:', error);
      socket.emit('error', 'Failed to expire message');
    }
  });

  // Delete a message for everyone. Only the sender may delete it. It is removed from
  // the database right away, and both sides are told so their screens update live.
  socket.on('deleteMessage', async ({ messageId } = {}) => {
    try {
      if (!socket.userId) {
        return socket.emit('error', 'Not authenticated');
      }
      const message = await Message.findById(messageId);
      if (!message || message.sender.toString() !== socket.userId.toString()) {
        return socket.emit('error', 'Message not found or not authorized');
      }

      await Message.deleteOne({ _id: message._id });

      const payload = { messageId: String(message._id), senderId: String(message.sender) };
      const receiverSocketId = onlineUsers.get(message.receiver.toString());
      if (receiverSocketId) {
        io.to(receiverSocketId).emit('messageDeleted', payload);
      }
      socket.emit('messageDeleted', payload);
    } catch (error) {
      console.error('Delete message error:', error);
      socket.emit('error', 'Failed to delete message');
    }
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    // Only drop the mapping if it still points at this socket; a reconnect
    // (new tab, page refresh) may already have registered a newer one.
    if (socket.userId && onlineUsers.get(socket.userId.toString()) === socket.id) {
      onlineUsers.delete(socket.userId.toString());
      
      // Notify others that user is offline
      socket.broadcast.emit('userOffline', {
        userId: socket.userId
      });
      
      console.log(`User ${socket.username} disconnected`);
    }
  });
};
