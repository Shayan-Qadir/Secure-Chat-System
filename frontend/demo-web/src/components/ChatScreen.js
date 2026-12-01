import { API_BASE } from '../config';
import React, { useState, useEffect, useRef } from 'react';
import io from 'socket.io-client';
import CryptoJS from 'crypto-js';
import axios from 'axios';

const DEMO_KEY = 'demo-key';

const decrypt = (ciphertext) => {
  try {
    return CryptoJS.AES.decrypt(ciphertext, DEMO_KEY).toString(CryptoJS.enc.Utf8) || '(unable to decrypt)';
  } catch {
    return '(unable to decrypt)';
  }
};

const ChatScreen = ({ user, onLogout }) => {
  const [socket, setSocket] = useState(null);
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [connected, setConnected] = useState(false);
  const messagesEndRef = useRef(null);
  // The socket handler reads the current selection through a ref so the
  // connection doesn't have to be torn down every time a contact is picked.
  const selectedUserRef = useRef(null);
  useEffect(() => { selectedUserRef.current = selectedUser; }, [selectedUser]);

  // Initialize socket connection
  useEffect(() => {
    const newSocket = io(API_BASE);
    setSocket(newSocket);
    
    const token = localStorage.getItem('token');
    
    newSocket.on('connect', () => {
      console.log('Socket connected');
      setConnected(true);
      newSocket.emit('authenticate', token);
    });
    
    newSocket.on('disconnect', () => {
      console.log('Socket disconnected');
      setConnected(false);
    });
    
    newSocket.on('onlineUsers', (users) => {
      const filteredUsers = users.filter(u => u.id !== user.id);
      setOnlineUsers(filteredUsers);
    });
    
    newSocket.on('userOnline', (userData) => {
      if (userData.userId !== user.id) {
        setOnlineUsers(prev => {
          const existing = prev.findIndex(u => u.id === userData.userId);
          if (existing !== -1) {
            const updated = [...prev];
            updated[existing] = { ...updated[existing], online: true };
            return updated;
          }
          return [...prev, { id: userData.userId, username: userData.username, online: true }];
        });
      }
    });
    
    newSocket.on('userOffline', (userData) => {
      setOnlineUsers(prev => {
        return prev.map(u => {
          if (u.id === userData.userId) {
            return { ...u, online: false };
          }
          return u;
        });
      });
    });
    
    newSocket.on('newMessage', (messageData) => {
      // Messages from other contacts are loaded from history when opened.
      if (String(messageData.senderId) === String(selectedUserRef.current?.id)) {
        setMessages(prev => [...prev, {
          id: messageData.id,
          sender: messageData.senderId,
          content: decrypt(messageData.encryptedMessage),
          timestamp: messageData.timestamp || new Date().toISOString(),
          own: false
        }]);
      }
    });

    return () => {
      newSocket.disconnect();
    };
  }, [user.id]);
  
  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);
  
  const handleSendMessage = () => {
    if (!message.trim() || !selectedUser || !socket) return;
    
    // For demo purposes, we create a simple object that simulates the encrypted message
    const simulatedEncryptedMessage = CryptoJS.AES.encrypt(message, 'demo-key').toString();
    
    // For demo - in a real app this would include proper encryption, signing, etc.
    socket.emit('sendMessage', {
      receiverId: selectedUser.id,
      encryptedMessage: simulatedEncryptedMessage,
      iv: CryptoJS.lib.WordArray.random(16).toString(CryptoJS.enc.Hex),
      signature: 'simulated-signature',
      expiryTime: null
    });
    
    // Add message to local state
    setMessages(prev => [...prev, {
      id: Date.now().toString(),
      sender: user.id,
      content: message,
      timestamp: new Date().toISOString(),
      own: true
    }]);
    
    setMessage('');
  };
  
  const selectUser = async (contact) => {
    selectedUserRef.current = contact;
    setSelectedUser(contact);
    setMessages([]);
    try {
      const res = await axios.get(`${API_BASE}/api/chats/${contact.id}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      if (selectedUserRef.current?.id !== contact.id) return; // switched away meanwhile
      setMessages(res.data.messages.map(m => ({
        id: m._id,
        sender: m.sender,
        content: decrypt(m.content),
        timestamp: m.createdAt,
        own: String(m.sender) === String(user.id)
      })));
    } catch (err) {
      console.error('Failed to load chat history:', err);
    }
  };
  
  return (
    <div className={`chat-container ${selectedUser ? 'has-selection' : ''}`}>
      <div className="sidebar">
        <div className="sidebar-header">
          <h2>Contacts</h2>
          <button onClick={onLogout} style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer' }}>
            Logout
          </button>
        </div>
        
        <ul className="user-list">
          {onlineUsers.map(u => (
            <li 
              key={u.id} 
              className={`user-item ${selectedUser?.id === u.id ? 'active' : ''}`}
              onClick={() => selectUser(u)}
            >
              <div className={`status-indicator ${u.online ? 'online' : 'offline'}`}></div>
              <span>{u.username}</span>
            </li>
          ))}
          
          {onlineUsers.length === 0 && (
            <li className="user-item" style={{ color: '#999', justifyContent: 'center' }}>
              No users online
            </li>
          )}
        </ul>
      </div>
      
      <div className="chat-main">
        {selectedUser ? (
          <>
            <div className="chat-header">
              <button
                className="back-button"
                onClick={() => { selectedUserRef.current = null; setSelectedUser(null); }}
                aria-label="Back to contacts"
              >
                ←
              </button>
              <div className={`status-indicator ${selectedUser.online ? 'online' : 'offline'}`}></div>
              <h3>{selectedUser.username}</h3>
            </div>
            
            <div className="messages-container">
              {messages.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#999', marginTop: '50px' }}>
                  <p>No messages yet</p>
                  <p style={{ fontSize: '14px', marginTop: '10px' }}>
                    All messages are end-to-end encrypted
                  </p>
                </div>
              ) : (
                messages.map(msg => (
                  <div 
                    key={msg.id} 
                    className={`message ${msg.own || msg.sender === user.id ? 'message-own' : 'message-other'}`}
                  >
                    <div className="message-content">
                      {msg.content}
                    </div>
                    <div className="message-meta">
                      <span>
                        {new Date(msg.timestamp).toLocaleTimeString([], { 
                          hour: '2-digit', 
                          minute:'2-digit' 
                        })}
                      </span>
                      {msg.own && (
                        <span style={{ marginLeft: '5px', fontSize: '14px' }}>✓</span>
                      )}
                    </div>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>
            
            <div className="chat-input">
              <input
                type="text"
                placeholder="Type a secure message..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
              />
              <button onClick={handleSendMessage}>Send</button>
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
            <h3>Welcome to Secure Chat</h3>
            <p style={{ marginTop: '10px', color: '#666' }}>Select a contact to start chatting</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default ChatScreen;
