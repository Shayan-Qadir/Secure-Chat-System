// API configuration
export const API_URL = process.env.NODE_ENV === 'production' 
  ? 'https://your-production-server.com/api'
  : 'http://localhost:5000/api';

// Socket.io configuration
export const SOCKET_URL = process.env.NODE_ENV === 'production'
  ? 'https://your-production-server.com'
  : 'http://localhost:5000';

// Encryption settings
export const ENCRYPTION_CONFIG = {
  // Key rotation interval in milliseconds (24 hours)
  KEY_ROTATION_INTERVAL: 24 * 60 * 60 * 1000,
  
  // Default message expiry time in seconds (7 days)
  DEFAULT_MESSAGE_EXPIRY: 7 * 24 * 60 * 60,
  
  // Available expiry options for messages
  EXPIRY_OPTIONS: [
    { label: 'Never', value: null },
    { label: '30 seconds', value: 30 },
    { label: '1 hour', value: 60 * 60 },
    { label: '24 hours', value: 24 * 60 * 60 },
    { label: '7 days', value: 7 * 24 * 60 * 60 },
  ]
};
