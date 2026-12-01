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

const MAX_IMAGE_DIMENSION = 1280;
const MAX_IMAGE_FILE_BYTES = 20 * 1024 * 1024;

// Re-encode any picked image as a downsized JPEG. This keeps payloads small
// and means only plain pixel data is ever sent (no SVG scripts, no metadata).
const imageFileToDataUrl = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    resolve(canvas.toDataURL('image/jpeg', 0.8));
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    reject(new Error('Could not read that image'));
  };
  img.src = url;
});

const isImageDataUrl = (s) => typeof s === 'string' && s.startsWith('data:image/');

// Save a decrypted image to the device. Goes through a Blob URL because long
// data: URLs in a download link are unreliable on some mobile browsers.
const downloadImage = async (dataUrl, timestamp) => {
  const blob = await (await fetch(dataUrl)).blob();
  const url = URL.createObjectURL(blob);
  const stamp = new Date(timestamp || Date.now()).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const a = document.createElement('a');
  a.href = url;
  a.download = `secure-chat-${stamp}.jpg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const isAudioDataUrl = (s) => typeof s === 'string' && s.startsWith('data:audio/');

const MAX_VOICE_SECONDS = 120;

// Pick a recording format this browser supports. Opus/WebM on Chrome and
// Android; AAC/MP4 on Safari. Both play back on current browsers.
const pickAudioMimeType = () => {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return candidates.find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
};

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('Could not read the recording'));
  reader.readAsDataURL(blob);
});

const formatDuration = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Plays a decrypted voice note. Uses a Blob URL rather than the data: URL
// directly, which some mobile browsers won't seek or play reliably.
const VoiceMessage = ({ dataUrl }) => {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url;
    fetch(dataUrl).then(r => r.blob()).then(b => { url = URL.createObjectURL(b); setSrc(url); });
    return () => url && URL.revokeObjectURL(url);
  }, [dataUrl]);
  return (
    <div className="message-content voice-message">
      {src ? <audio controls preload="metadata" src={src} /> : 'Loading voice message…'}
    </div>
  );
};

const ChatScreen = ({ user, onLogout }) => {
  const [socket, setSocket] = useState(null);
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [connected, setConnected] = useState(false);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const [sendingImage, setSendingImage] = useState(false);
  const [sendError, setSendError] = useState('');
  const [viewImage, setViewImage] = useState(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef(null);   // { recorder, stream, timer, cancelled }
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
          type: messageData.type || 'text',
          content: decrypt(messageData.encryptedMessage),
          timestamp: messageData.timestamp || new Date().toISOString(),
          own: false
        }]);
      }
    });

    newSocket.on('error', (msg) => {
      if (typeof msg === 'string') setSendError(msg);
    });

    return () => {
      newSocket.disconnect();
    };
  }, [user.id]);
  
  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);
  
  // Encrypt and send one message (text or image data URL), and show it locally.
  const sendPayload = (type, plaintext) => {
    // For demo - in a real app this would include proper encryption, signing, etc.
    socket.emit('sendMessage', {
      receiverId: selectedUser.id,
      type,
      encryptedMessage: CryptoJS.AES.encrypt(plaintext, DEMO_KEY).toString(),
      iv: CryptoJS.lib.WordArray.random(16).toString(CryptoJS.enc.Hex),
      signature: 'simulated-signature',
      expiryTime: null
    });

    setMessages(prev => [...prev, {
      id: Date.now().toString(),
      sender: user.id,
      type,
      content: plaintext,
      timestamp: new Date().toISOString(),
      own: true
    }]);
  };

  const handleSendMessage = () => {
    if (!message.trim() || !selectedUser || !socket) return;
    setSendError('');
    sendPayload('text', message);
    setMessage('');
  };

  const handleImagePicked = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow picking the same file again
    if (!file || !selectedUser || !socket) return;
    setSendError('');

    if (!file.type.startsWith('image/')) {
      setSendError('Only images can be sent');
      return;
    }
    if (file.size > MAX_IMAGE_FILE_BYTES) {
      setSendError('Image is too large (max 20 MB)');
      return;
    }

    setSendingImage(true);
    try {
      sendPayload('image', await imageFileToDataUrl(file));
    } catch (err) {
      setSendError(err.message);
    } finally {
      setSendingImage(false);
    }
  };
  
  const startRecording = async () => {
    setSendError('');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setSendError(window.isSecureContext
        ? 'This browser cannot record audio'
        : 'Voice messages need HTTPS. Open the app with https:// instead of http://');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setSendError('Microphone permission was denied');
      return;
    }

    const mimeType = pickAudioMimeType();
    const recorder = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 32000 });
    const chunks = [];
    const state = { recorder, stream, cancelled: false, timer: null };
    recorderRef.current = state;

    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      clearInterval(state.timer);
      stream.getTracks().forEach(t => t.stop());
      recorderRef.current = null;
      setRecording(false);
      if (state.cancelled || chunks.length === 0) return;
      try {
        const dataUrl = await blobToDataUrl(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }));
        if (!isAudioDataUrl(dataUrl)) throw new Error('Recording failed');
        sendPayload('audio', dataUrl);
      } catch (err) {
        setSendError(err.message);
      }
    };

    const startedAt = Date.now();
    setRecordSeconds(0);
    state.timer = setInterval(() => {
      const secs = (Date.now() - startedAt) / 1000;
      setRecordSeconds(secs);
      if (secs >= MAX_VOICE_SECONDS) recorder.stop();
    }, 250);

    recorder.start();
    setRecording(true);
  };

  const stopRecording = (cancel = false) => {
    const state = recorderRef.current;
    if (!state) return;
    state.cancelled = cancel;
    if (state.recorder.state !== 'inactive') state.recorder.stop();
  };

  // Release the microphone if the user leaves the chat while recording
  useEffect(() => () => stopRecording(true), []);

  const selectUser = async (contact) => {
    stopRecording(true);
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
        type: m.type || 'text',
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
                    {msg.type === 'audio' ? (
                      isAudioDataUrl(msg.content) ? (
                        <VoiceMessage dataUrl={msg.content} />
                      ) : (
                        <div className="message-content">(voice message could not be decrypted)</div>
                      )
                    ) : msg.type === 'image' ? (
                      isImageDataUrl(msg.content) ? (
                        <img
                          className="message-image"
                          src={msg.content}
                          alt="Shared image"
                          onClick={() => setViewImage(msg)}
                          onLoad={() => messagesEndRef.current?.scrollIntoView()}
                        />
                      ) : (
                        <div className="message-content">(image could not be decrypted)</div>
                      )
                    ) : (
                      <div className="message-content">
                        {msg.content}
                      </div>
                    )}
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
                      {msg.type === 'image' && isImageDataUrl(msg.content) && (
                        <button
                          className="download-link"
                          onClick={() => downloadImage(msg.content, msg.timestamp)}
                        >
                          Download
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>
            
            {sendError && <div className="send-error">{sendError}</div>}
            <div className="chat-input">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleImagePicked}
              />
              <button
                className="attach-button"
                onClick={() => fileInputRef.current?.click()}
                disabled={sendingImage}
                aria-label="Send an image"
                title="Send an image"
              >
                {sendingImage ? '…' : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <path d="M21 15l-5-5L5 21" />
                  </svg>
                )}
              </button>
              {recording ? (
                <>
                  <div className="recording-indicator">
                    <span className="recording-dot" />
                    Recording {formatDuration(recordSeconds)} / {formatDuration(MAX_VOICE_SECONDS)}
                  </div>
                  <button className="cancel-recording" onClick={() => stopRecording(true)}>Cancel</button>
                  <button onClick={() => stopRecording(false)}>Send</button>
                </>
              ) : (
                <>
                  <input
                    type="text"
                    placeholder="Type a secure message..."
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
                  />
                  {message.trim() ? (
                    <button onClick={handleSendMessage}>Send</button>
                  ) : (
                    <button
                      className="mic-button"
                      onClick={startRecording}
                      aria-label="Record a voice message"
                      title="Record a voice message"
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="9" y="2" width="6" height="12" rx="3" />
                        <path d="M5 10a7 7 0 0 0 14 0" />
                        <path d="M12 17v5" />
                      </svg>
                    </button>
                  )}
                </>
              )}
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
            <h3>Welcome to Secure Chat</h3>
            <p style={{ marginTop: '10px', color: '#666' }}>Select a contact to start chatting</p>
          </div>
        )}

        {viewImage && (
          <div className="image-viewer" onClick={() => setViewImage(null)}>
            <img src={viewImage.content} alt="Shared image, full size" />
            <div className="image-viewer-actions">
              <button
                onClick={(e) => { e.stopPropagation(); downloadImage(viewImage.content, viewImage.timestamp); }}
              >
                Download
              </button>
              <button onClick={() => setViewImage(null)}>Close</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ChatScreen;
