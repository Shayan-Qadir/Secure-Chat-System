import React, { createContext, useState, useEffect, useContext } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SocketContext from './SocketContext';
import AuthContext from './AuthContext';
import { 
  getKeys, 
  getSessionKey, 
  encryptMessage, 
  tryDecrypt, 
  signData, 
  verifySignature 
} from '../utils/cryptoUtils';
import axios from 'axios';
import { API_URL, ENCRYPTION_CONFIG } from '../config';

const ChatContext = createContext();

export const ChatProvider = ({ children }) => {
  const [chats, setChats] = useState({});
  const [activeChat, setActiveChat] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  
  const { socket, onlineUsers, initiateKeyExchange, pendingKeyExchanges } = useContext(SocketContext);
  const { user } = useContext(AuthContext);

  // Load previous messages when a chat is selected
  useEffect(() => {
    if (activeChat) {
      loadMessages(activeChat);
    }
  }, [activeChat]);

  // Set up message listeners
  useEffect(() => {
    if (!socket) return;
    
    socket.on('newMessage', async (message) => {
      try {
        const { id, senderId, senderUsername, encryptedMessage, iv, signature, timestamp } = message;
        
        // Get session key for this sender
        const sessionKey = await getSessionKey(senderId);
        if (!sessionKey) {
          console.warn('No session key found for sender:', senderId);
          return;
        }
        
        // Get the sender's public key for verification
        const sender = onlineUsers.find(user => user.id === senderId);
        if (!sender || !sender.publicKey) {
          console.warn('Could not find sender public key');
          return;
        }
        
        // Decrypt the message
        const decryptedMessage = await tryDecrypt(encryptedMessage, iv, message.authTag, sessionKey);
        
        // Verify signature
        const isVerified = verifySignature(
          decryptedMessage,
          signature,
          sender.publicKey
        );
        
        if (!isVerified) {
          console.warn('Message signature verification failed');
          return;
        }
        
        // Add message to chat
        setChats(prev => {
          const chatMessages = prev[senderId]?.messages || [];
          return {
            ...prev,
            [senderId]: {
              userId: senderId,
              username: senderUsername,
              messages: [...chatMessages, {
                id,
                sender: senderId,
                content: decryptedMessage,
                timestamp,
                verified: isVerified,
                expiresAt: message.expiresAt
              }]
            }
          };
        });
        
      } catch (error) {
        console.error('Error processing incoming message:', error);
      }
    });
    
    socket.on('messageExpired', ({ messageId }) => {
      setChats(prev => {
        const newChats = { ...prev };
        
        // Find and remove expired message from all chats
        Object.keys(newChats).forEach(userId => {
          const chat = newChats[userId];
          const messageIndex = chat.messages.findIndex(msg => msg.id === messageId);
          
          if (messageIndex !== -1) {
            chat.messages = [
              ...chat.messages.slice(0, messageIndex),
              ...chat.messages.slice(messageIndex + 1)
            ];
          }
        });
        
        return newChats;
      });
    });
    
    return () => {
      socket.off('newMessage');
      socket.off('messageExpired');
    };
  }, [socket, onlineUsers]);

  // Load chat messages from the server
  const loadMessages = async (userId) => {
    try {
      setLoading(true);
      setError(null);
      
      // Check if we have a session key with this user
      let sessionKey = await getSessionKey(userId);
      
      // If no session key, initiate key exchange
      if (!sessionKey && !pendingKeyExchanges[userId]) {
        await initiateKeyExchange(userId);
        // Early return - messages will be loaded after key exchange
        setLoading(false);
        return;
      }
      
      if (!sessionKey) {
        setLoading(false);
        return; // Wait for key exchange to complete
      }
      
      // Load messages from local storage or API
      const res = await axios.get(`${API_URL}/chats/${userId}`);
      
      const decryptedMessages = await Promise.all(
        res.data.messages.map(async (msg) => {
          try {
            const decryptedContent = await tryDecrypt(
              msg.content,
              msg.iv,
              msg.authTag,
              sessionKey
            );
            
            // Get sender public key for verification
            const senderPublicKey = msg.sender === user.id 
              ? (await getKeys()).ecdsaPublicKey 
              : onlineUsers.find(u => u.id === msg.sender)?.publicKey;
            
            if (!senderPublicKey) {
              console.warn('Sender public key not found');
              return null;
            }
            
            // Verify signature
            const isVerified = verifySignature(
              decryptedContent,
              msg.signature,
              senderPublicKey
            );
            
            return {
              id: msg._id,
              sender: msg.sender,
              content: decryptedContent,
              timestamp: msg.createdAt,
              verified: isVerified,
              expiresAt: msg.expiresAt
            };
          } catch (error) {
            console.error('Error decrypting message:', error);
            return null;
          }
        })
      );
      
      // Filter out messages that couldn't be decrypted
      const validMessages = decryptedMessages.filter(msg => msg !== null);
      
      // Get user info
      const recipient = onlineUsers.find(u => u.id === userId) || { id: userId, username: 'Unknown' };
      
      // Update chats state
      setChats(prev => ({
        ...prev,
        [userId]: {
          userId,
          username: recipient.username,
          messages: validMessages
        }
      }));
      
    } catch (error) {
      console.error('Error loading messages:', error);
      setError('Failed to load messages');
    } finally {
      setLoading(false);
    }
  };

  // Send a message to a user
  const sendMessage = async (receiverId, messageContent, expiryTime = null) => {
    try {
      if (!socket) {
        throw new Error('Socket not connected');
      }
      
      // Get session key for this recipient
      let sessionKey = await getSessionKey(receiverId);
      
      // If no session key, initiate key exchange first
      if (!sessionKey) {
        await initiateKeyExchange(receiverId);
        throw new Error('Key exchange in progress - please try again momentarily');
      }
      
      // Get our keys for signing
      const keys = await getKeys();
      if (!keys) {
        throw new Error('No keys available');
      }
      
      // Encrypt the message
      const { encryptedData, iv, authTag } = encryptMessage(messageContent, sessionKey);
      
      // Sign the message
      const signature = signData(messageContent, keys.ecdsaPrivateKey);
      
      // Calculate expiry time in milliseconds (if provided)
      const expiresAt = expiryTime ? Date.now() + (expiryTime * 1000) : null;
      
      // Send message through socket
      socket.emit('sendMessage', {
        receiverId,
        encryptedMessage: encryptedData,
        iv,
        authTag,
        signature,
        expiryTime: expiryTime
      });
      
      // Optimistically add to our chat (will be updated with server-provided ID later)
      const tempId = `temp-${Date.now()}`;
      setChats(prev => {
        const chatMessages = prev[receiverId]?.messages || [];
        const recipient = onlineUsers.find(u => u.id === receiverId) || { id: receiverId, username: 'Unknown' };
        
        return {
          ...prev,
          [receiverId]: {
            userId: receiverId,
            username: recipient.username,
            messages: [...chatMessages, {
              id: tempId,
              sender: user.id,
              content: messageContent,
              timestamp: new Date().toISOString(),
              verified: true,
              pending: true,
              expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null
            }]
          }
        };
      });
      
      return tempId;
    } catch (error) {
      console.error('Error sending message:', error);
      setError('Failed to send message');
      throw error;
    }
  };

  // Delete or expire a message
  const expireMessage = async (messageId, chatUserId) => {
    try {
      if (!socket) {
        throw new Error('Socket not connected');
      }
      
      // Send expire request
      socket.emit('expireMessage', { messageId });
      
      // Optimistically remove message from local state
      setChats(prev => {
        const chat = prev[chatUserId];
        if (!chat) return prev;
        
        const updatedMessages = chat.messages.filter(msg => msg.id !== messageId);
        
        return {
          ...prev,
          [chatUserId]: {
            ...chat,
            messages: updatedMessages
          }
        };
      });
      
    } catch (error) {
      console.error('Error expiring message:', error);
      setError('Failed to expire message');
    }
  };

  return (
    <ChatContext.Provider
      value={{
        chats,
        activeChat,
        setActiveChat,
        loading,
        error,
        sendMessage,
        expireMessage,
        loadMessages
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

export default ChatContext;
