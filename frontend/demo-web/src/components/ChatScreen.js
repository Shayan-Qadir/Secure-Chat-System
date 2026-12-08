import { API_BASE } from '../config';
import React, { useState, useEffect, useRef } from 'react';
import io from 'socket.io-client';
import axios from 'axios';
import { deriveChatKey, encryptMessage, decryptMessage, isLegacyCiphertext } from '../e2ee';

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

const WAVE_BARS = 36;
const LIVE_BARS = 32;

const PlayIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z" /></svg>
);
const PauseIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
);

// Stable pseudo-waveform for when the browser can't decode the audio itself
const fallbackPeaks = (seed) => {
  let h = 0;
  for (let i = 0; i < seed.length; i += 997) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return Array.from({ length: WAVE_BARS }, () => {
    h = (h * 1103515245 + 12345) >>> 0;
    return 0.25 + (h / 2 ** 32) * 0.75;
  });
};

// Decode the clip to get its real waveform and duration. MediaRecorder WebM
// files carry no duration header, so <audio> alone would report Infinity.
const analyseAudio = async (blob) => {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Offline(1, 1, 44100);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  const data = buf.getChannelData(0);
  const block = Math.max(1, Math.floor(data.length / WAVE_BARS));
  const stride = Math.max(1, Math.floor(block / 200)); // sample, don't scan every point
  const peaks = [];
  for (let b = 0; b < WAVE_BARS; b++) {
    let max = 0;
    for (let i = b * block; i < (b + 1) * block && i < data.length; i += stride) {
      const v = Math.abs(data[i]);
      if (v > max) max = v;
    }
    peaks.push(max);
  }
  const top = Math.max(...peaks) || 1;
  return { peaks: peaks.map(p => Math.max(0.12, p / top)), duration: buf.duration };
};

// Plays a decrypted voice note with a WhatsApp-style waveform player.
const VoiceMessage = ({ dataUrl, own }) => {
  const audioRef = useRef(null);
  const [src, setSrc] = useState(null);
  const [peaks, setPeaks] = useState(null);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let url;
    let cancelled = false;
    (async () => {
      const blob = await (await fetch(dataUrl)).blob();
      if (cancelled) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
      try {
        const info = await analyseAudio(blob);
        if (!cancelled) { setPeaks(info.peaks); setDuration(info.duration); }
      } catch {
        if (!cancelled) setPeaks(fallbackPeaks(dataUrl));
      }
    })();
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [dataUrl]);

  // Smooth progress while playing
  useEffect(() => {
    if (!playing) return;
    let raf;
    const tick = () => {
      if (audioRef.current) setCurrent(audioRef.current.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // Only one voice note plays at a time
  useEffect(() => {
    const onOtherPlay = (e) => { if (e.detail !== audioRef.current) audioRef.current?.pause(); };
    window.addEventListener('voice-note-play', onOtherPlay);
    return () => window.removeEventListener('voice-note-play', onOtherPlay);
  }, []);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) {
      window.dispatchEvent(new CustomEvent('voice-note-play', { detail: a }));
      a.play().catch(() => setPlaying(false));
    } else {
      a.pause();
    }
  };

  const seekTo = (ratio) => {
    const a = audioRef.current;
    const total = duration || (Number.isFinite(a?.duration) ? a.duration : 0);
    if (!a || !total) return;
    a.currentTime = Math.min(total, Math.max(0, ratio * total));
    setCurrent(a.currentTime);
  };

  const onWaveClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    seekTo((e.clientX - rect.left) / rect.width);
  };

  const onWaveKey = (e) => {
    const total = duration || 0;
    if (!total) return;
    if (e.key === 'ArrowRight') seekTo((current + 5) / total);
    if (e.key === 'ArrowLeft') seekTo((current - 5) / total);
  };

  const progress = duration ? Math.min(1, current / duration) : 0;
  const bars = peaks || Array(WAVE_BARS).fill(0.15);

  return (
    <div className={`voice-message ${own ? 'voice-own' : ''}`}>
      <button
        className="voice-play"
        onClick={toggle}
        disabled={!src}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <div className="voice-body">
        <div
          className={`voice-wave ${peaks ? '' : 'voice-wave-loading'}`}
          onClick={onWaveClick}
          onKeyDown={onWaveKey}
          role="slider"
          tabIndex={0}
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(current)}
        >
          {bars.map((h, i) => (
            <span
              key={i}
              className={(i + 0.5) / WAVE_BARS <= progress ? 'played' : ''}
              style={{ height: `${Math.round(h * 100)}%` }}
            />
          ))}
        </div>
        <div className="voice-time">
          {formatDuration(playing || current > 0 ? current : duration)}
        </div>
      </div>
      <audio
        ref={audioRef}
        src={src || undefined}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setCurrent(0); }}
        onLoadedMetadata={(e) => {
          if (!duration && Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
      />
    </div>
  );
};

const ChatScreen = ({ user, keys, onLogout, onSetup2FA }) => {
  const [socket, setSocket] = useState(null);
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  // connected = logged in on the live socket. The banner only shows after we've been
  // connected once, so it doesn't flash while the page first loads.
  const [connected, setConnected] = useState(true);
  const authedRef = useRef(false);
  const everConnectedRef = useRef(false);
  const outboxRef = useRef([]);   // messages sent but not yet confirmed by the server
  const loadHistoryRef = useRef(null);   // latest loadHistory, for the socket handlers
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const [sendingImage, setSendingImage] = useState(false);
  const [sendError, setSendError] = useState('');
  const [viewImage, setViewImage] = useState(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordLevels, setRecordLevels] = useState([]);
  const recorderRef = useRef(null);   // { recorder, stream, timer, cancelled }
  // The socket handler reads the current selection through a ref so the
  // connection doesn't have to be torn down every time a contact is picked.
  const selectedUserRef = useRef(null);
  useEffect(() => { selectedUserRef.current = selectedUser; }, [selectedUser]);

  // AES-GCM key per contact: { [contactId]: Promise<CryptoKey> }. Derived once from our
  // private key and the contact's public key (fetched from the server).
  const chatKeysRef = useRef(new Map());
  const sendChainRef = useRef(Promise.resolve());   // keeps our sends in order

  const getChatKey = (contactId) => {
    const id = String(contactId);
    let key = chatKeysRef.current.get(id);
    if (!key) {
      key = (async () => {
        const res = await axios.get(`${API_BASE}/api/users/${id}`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
        });
        try {
          return await deriveChatKey(keys.privateKey, res.data.data.publicKey);
        } catch {
          throw new Error(`${res.data.data.username} has no encryption key yet. They need to log in once with this version.`);
        }
      })();
      key.catch(() => chatKeysRef.current.delete(id));   // try again next time
      chatKeysRef.current.set(id, key);
    }
    return key;
  };

  // Decrypt one message. Never throws: unreadable messages get a placeholder, which
  // image/voice bubbles also detect (it isn't a data: URL).
  const openMessage = async ({ ciphertext, iv, senderId, receiverId, type }) => {
    if (isLegacyCiphertext(ciphertext)) return '(sent with the old demo encryption, can no longer be read)';
    const contactId = String(senderId) === String(user.id) ? receiverId : senderId;
    try {
      return await decryptMessage(await getChatKey(contactId), ciphertext, iv, { senderId, receiverId, type });
    } catch {
      return '(could not decrypt this message)';
    }
  };

  // Notifications: unread message ids per contact id ({ [contactId]: [messageId, ...] }),
  // so a deleted unread message can be taken off the count, and a pop-up for the latest one
  const [unread, setUnread] = useState({});
  const [toast, setToast] = useState(null);   // { senderId, from, text }
  const toastTimerRef = useRef(null);

  // Ask once for permission to show system notifications (used when the tab is in the background)
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  // Show the total unread count in the browser tab title, e.g. "(2) Secure Chat - Demo"
  useEffect(() => {
    const base = 'Secure Chat - Demo';
    const total = Object.values(unread).reduce((sum, ids) => sum + ids.length, 0);
    document.title = total ? `(${total}) ${base}` : base;
    return () => { document.title = base; };
  }, [unread]);

  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  const notify = (messageData, content) => {
    const from = messageData.senderUsername || 'Someone';
    const type = messageData.type || 'text';
    const text = type === 'image' ? 'Sent a photo'
      : type === 'audio' ? 'Sent a voice message'
      : content.slice(0, 80);
    const senderId = String(messageData.senderId);
    const chatOpen = senderId === String(selectedUserRef.current?.id);

    if (!chatOpen) {
      setUnread(prev => ({ ...prev, [senderId]: [...(prev[senderId] || []), String(messageData.id)] }));
      setToast({ senderId, from, text, messageId: String(messageData.id) });
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setToast(null), 5000);
    }

    // System notification only when the user isn't looking at this tab
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(`New message from ${from}`, { body: text, tag: `chat-${senderId}` });
        n.onclick = () => { window.focus(); n.close(); };
      } catch (e) { /* some browsers only allow notifications from a service worker */ }
    }
  };

  // Initialize socket connection
  useEffect(() => {
    const newSocket = io(API_BASE);
    setSocket(newSocket);
    
    const token = localStorage.getItem('token');
    
    newSocket.on('connect', () => {
      console.log('Socket connected');
      newSocket.emit('authenticate', token);
    });

    newSocket.on('disconnect', () => {
      console.log('Socket disconnected');
      authedRef.current = false;
      if (everConnectedRef.current) setConnected(false);
    });

    newSocket.on('onlineUsers', (users) => {
      // The server sends this list at the end of a successful 'authenticate', so it is
      // the signal that we are logged in on the socket and can (re)send pending messages.
      const isReconnect = everConnectedRef.current;
      authedRef.current = true;
      everConnectedRef.current = true;
      setConnected(true);
      outboxRef.current.forEach(item => newSocket.emit('sendMessage', item));
      // After an outage, refresh the open chat: messages sent to us while we were
      // disconnected were only stored in the database, not pushed to us.
      if (isReconnect && selectedUserRef.current) {
        loadHistoryRef.current?.(selectedUserRef.current);
      }

      // Everyone in this list is online right now; mark them so the dot is green
      const filteredUsers = users
        .filter(u => u.id !== user.id)
        .map(u => ({ ...u, online: true }));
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
    
    // Decrypt incoming messages one at a time, so a slow image doesn't let the
    // text sent after it jump ahead.
    let incoming = Promise.resolve();
    newSocket.on('newMessage', (messageData) => {
      incoming = incoming.then(async () => {
        const type = messageData.type || 'text';
        const content = await openMessage({
          ciphertext: messageData.encryptedMessage,
          iv: messageData.iv,
          senderId: messageData.senderId,
          receiverId: user.id,
          type
        });
        notify(messageData, content);
        // Messages from other contacts are loaded from history when opened.
        if (String(messageData.senderId) === String(selectedUserRef.current?.id)) {
          setMessages(prev => [...prev, {
            id: messageData.id,
            sender: messageData.senderId,
            type,
            content,
            timestamp: messageData.timestamp || new Date().toISOString(),
            own: false
          }]);
        }
      }).catch(err => console.warn('Could not show incoming message:', err));   // keep the chain alive
    });

    newSocket.on('error', (msg) => {
      if (typeof msg === 'string') setSendError(msg);
    });

    // The server saved our message: drop it from the outbox and show the tick
    newSocket.on('messageSent', ({ id, clientId }) => {
      if (!clientId) return;
      outboxRef.current = outboxRef.current.filter(item => item.clientId !== clientId);
      setMessages(prev => (
        // If a history reload already brought this message in, drop the pending copy
        prev.some(m => String(m.id) === String(id))
          ? prev.filter(m => m.id !== clientId)
          : prev.map(m => (m.id === clientId ? { ...m, id, status: 'sent' } : m))
      ));
    });

    // A message was deleted (by us, or by the other person): remove it everywhere
    newSocket.on('messageDeleted', ({ messageId }) => {
      const id = String(messageId);
      setMessages(prev => prev.filter(m => String(m.id) !== id));
      setUnread(prev => {
        const next = {};
        for (const [contactId, ids] of Object.entries(prev)) {
          const left = ids.filter(x => x !== id);
          if (left.length) next[contactId] = left;
        }
        return next;
      });
      setToast(t => (t && t.messageId === id ? null : t));
    });

    // The server rejected our message (too large, etc.): don't retry it
    newSocket.on('messageFailed', ({ clientId }) => {
      if (!clientId) return;
      outboxRef.current = outboxRef.current.filter(item => item.clientId !== clientId);
      setMessages(prev => prev.map(m => (m.id === clientId ? { ...m, status: 'failed' } : m)));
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
    const clientId = `c-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const receiverId = selectedUser.id;
    const sentAt = new Date().toISOString();   // client-side only (shown while pending)

    // Encrypt (AES-256-GCM with the key we share with this contact), then queue.
    // The outbox only ever holds ciphertext: it is re-sent as-is after a reconnect.
    sendChainRef.current = sendChainRef.current.then(async () => {
      const { ciphertext, iv } = await encryptMessage(
        await getChatKey(receiverId), plaintext, { senderId: user.id, receiverId, type }
      );
      const item = { clientId, receiverId, type, encryptedMessage: ciphertext, iv, expiryTime: null, sentAt };
      // Keep it in the outbox until the server confirms (messageSent). If we're offline
      // it is sent when the connection is back and we're logged in again.
      outboxRef.current = [...outboxRef.current, item];
      if (authedRef.current) socket.emit('sendMessage', item);
    }).catch(err => {
      setSendError(err.message);
      setMessages(prev => prev.map(m => (m.id === clientId ? { ...m, status: 'failed' } : m)));
    });

    setMessages(prev => [...prev, {
      id: clientId,
      sender: user.id,
      type,
      content: plaintext,
      timestamp: sentAt,
      own: true,
      status: 'sending'
    }]);
  };

  // Delete one of our own messages for everyone. A message the server never accepted
  // ("Not sent") only exists on this screen, so it is just removed locally.
  const deleteMessage = (msg) => {
    if (msg.status === 'failed') {
      setMessages(prev => prev.filter(m => m.id !== msg.id));
      return;
    }
    if (!window.confirm('Delete this message for everyone?')) return;
    if (!socket || !connected) {
      setSendError('Can\'t delete while the connection is down');
      return;
    }
    setSendError('');
    socket.emit('deleteMessage', { messageId: msg.id });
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

    // Live input level meter (purely visual; recording works without it)
    setRecordLevels([]);
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let raf;
      let last = 0;
      const tick = (t) => {
        if (t - last > 80) {
          last = t;
          analyser.getByteTimeDomainData(samples);
          let sum = 0;
          for (const v of samples) { const x = (v - 128) / 128; sum += x * x; }
          const level = Math.min(1, Math.sqrt(sum / samples.length) * 5);
          setRecordLevels(prev => [...prev.slice(-(LIVE_BARS - 1)), level]);
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      state.stopMeter = () => { cancelAnimationFrame(raf); ctx.close(); };
    } catch {
      state.stopMeter = () => {};
    }

    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      clearInterval(state.timer);
      state.stopMeter();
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
    // Opening the chat marks its messages as read
    setUnread(prev => { const next = { ...prev }; delete next[String(contact.id)]; return next; });
    setToast(t => (t && t.senderId === String(contact.id) ? null : t));
    // Re-fetch their public key on open, in case they logged in on a new browser (new key)
    chatKeysRef.current.delete(String(contact.id));
    await loadHistory(contact);
  };

  // Load a chat's history from the server (also used after a reconnect, to pick up
  // anything that arrived while our connection was down).
  const loadHistory = async (contact) => {
    // Our own messages to this contact that the server hasn't confirmed yet (e.g. sent
    // while the connection was down). History doesn't have them, so show them after it.
    const pending = () => Promise.all(outboxRef.current
      .filter(item => String(item.receiverId) === String(contact.id))
      .map(async item => ({
        id: item.clientId,
        sender: user.id,
        type: item.type,
        content: await openMessage({
          ciphertext: item.encryptedMessage, iv: item.iv,
          senderId: user.id, receiverId: item.receiverId, type: item.type
        }),
        timestamp: item.sentAt,
        own: true,
        status: 'sending'
      })));
    try {
      const res = await axios.get(`${API_BASE}/api/chats/${contact.id}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      if (selectedUserRef.current?.id !== contact.id) return; // switched away meanwhile
      const history = await Promise.all(res.data.messages.map(async m => {
        const type = m.type || 'text';
        return {
          id: m._id,
          sender: m.sender,
          type,
          content: await openMessage({ ciphertext: m.content, iv: m.iv, senderId: m.sender, receiverId: m.receiver, type }),
          timestamp: m.createdAt,
          own: String(m.sender) === String(user.id)
        };
      }));
      const queued = await pending();
      if (selectedUserRef.current?.id !== contact.id) return;
      setMessages([...history, ...queued]);
    } catch (err) {
      console.warn('Failed to load chat history:', err);
      const queued = await pending();
      if (selectedUserRef.current?.id === contact.id) setMessages(queued);
    }
  };
  loadHistoryRef.current = loadHistory;
  
  return (
    <div className={`chat-container ${selectedUser ? 'has-selection' : ''}`}>
      {!connected && (
        <div className="connection-banner" role="alert">
          Connection lost. Reconnecting… Messages you send will be delivered when it's back.
        </div>
      )}
      {toast && (
        <div
          className="message-toast"
          role="status"
          onClick={() => {
            const contact = onlineUsers.find(u => String(u.id) === toast.senderId);
            if (contact) selectUser(contact);
            setToast(null);
          }}
        >
          <strong>New message from {toast.from}</strong>
          <span>{toast.text}</span>
        </div>
      )}
      <div className="sidebar">
        <div className="sidebar-header">
          <h2>Contacts</h2>
          {user?.twoFactorEnabled ? (
            <span style={{ fontSize: '12px', opacity: 0.85 }}>2FA on</span>
          ) : (
            <button onClick={onSetup2FA} style={{ background: 'none', border: '1px solid white', borderRadius: '4px', color: 'white', cursor: 'pointer', padding: '2px 8px' }}>
              Enable 2FA
            </button>
          )}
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
              {/* while our own connection is down we can't know who is online: show grey */}
              <div className={`status-indicator ${connected && u.online ? 'online' : 'offline'}`}></div>
              <span>{u.username}</span>
              {unread[String(u.id)]?.length > 0 && (
                <span className="unread-badge" aria-label={`${unread[String(u.id)].length} unread`}>
                  {unread[String(u.id)].length}
                </span>
              )}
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
              {/* look up live status; selectedUser is a snapshot from when it was clicked */}
              <div className={`status-indicator ${connected && onlineUsers.find(u => u.id === selectedUser.id)?.online ? 'online' : 'offline'}`}></div>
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
                        <VoiceMessage dataUrl={msg.content} own={msg.own || msg.sender === user.id} />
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
                      {msg.own && msg.status === 'sending' && (
                        <span className="msg-status" title="Waiting for the server">Sending…</span>
                      )}
                      {msg.own && msg.status === 'failed' && (
                        <span className="msg-status failed">Not sent</span>
                      )}
                      {msg.own && msg.status !== 'sending' && msg.status !== 'failed' && (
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
                      {(msg.own || msg.sender === user.id) && msg.status !== 'sending' && (
                        <button
                          className="delete-link"
                          onClick={() => deleteMessage(msg)}
                          aria-label={msg.status === 'failed' ? 'Remove unsent message' : 'Delete message'}
                        >
                          {msg.status === 'failed' ? 'Remove' : 'Delete'}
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
              {!recording && (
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
              )}
              {recording ? (
                <div className="recording-bar">
                  <button
                    className="recording-cancel"
                    onClick={() => stopRecording(true)}
                    aria-label="Discard recording"
                    title="Discard"
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    </svg>
                  </button>
                  <span className="recording-dot" />
                  <span className="recording-time">{formatDuration(recordSeconds)}</span>
                  <div className="recording-levels" aria-hidden="true">
                    {Array.from({ length: LIVE_BARS }, (_, i) => {
                      const level = recordLevels[recordLevels.length - LIVE_BARS + i];
                      return <span key={i} style={{ height: `${Math.round(Math.max(0.1, level ?? 0) * 100)}%` }} />;
                    })}
                  </div>
                  <span className="recording-limit">{formatDuration(MAX_VOICE_SECONDS - recordSeconds)} left</span>
                  <button
                    className="recording-send"
                    onClick={() => stopRecording(false)}
                    aria-label="Send voice message"
                    title="Send"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M3.4 20.4l17.45-7.48a1 1 0 0 0 0-1.84L3.4 3.6a1 1 0 0 0-1.39 1.16L4 11l9 1-9 1-1.99 6.24a1 1 0 0 0 1.39 1.16z" />
                    </svg>
                  </button>
                </div>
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
