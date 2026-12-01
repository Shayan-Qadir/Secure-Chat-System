import React, { createContext, useState, useEffect, useContext } from 'react';
import io from 'socket.io-client';
import { SOCKET_URL } from '../config';
import AuthContext from './AuthContext';
import { 
  getKeys, 
  computeSharedSecret, 
  storeSessionKey, 
  rotateKeys,
  scheduleKeyRotation
} from '../utils/cryptoUtils';

const SocketContext = createContext();

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [pendingKeyExchanges, setPendingKeyExchanges] = useState({});
  
  const { isAuthenticated, user, logout } = useContext(AuthContext);

  // Initialize socket connection when authenticated
  useEffect(() => {
    if (isAuthenticated && user) {
      // Get token from localStorage
      const token = localStorage.getItem('token');
      
      // Initialize socket connection
      const socketInstance = io(SOCKET_URL);
      
      socketInstance.on('connect', () => {
        console.log('Socket connected');
        // Authenticate socket connection
        socketInstance.emit('authenticate', token);
        setConnected(true);
      });
      
      socketInstance.on('onlineUsers', (users) => {
        setOnlineUsers(users);
      });
      
      socketInstance.on('userOnline', (user) => {
        setOnlineUsers(prev => [...prev.filter(u => u.id !== user.userId), {
          id: user.userId,
          username: user.username
        }]);
      });
      
      socketInstance.on('userOffline', (userData) => {
        setOnlineUsers(prev => prev.filter(user => user.id !== userData.userId));
      });
      
      socketInstance.on('error', (error) => {
        console.error('Socket error:', error);
        // If authentication error, logout
        if (error === 'Authentication failed') {
          logout();
        }
      });
      
      socketInstance.on('disconnect', () => {
        console.log('Socket disconnected');
        setConnected(false);
      });
      
      // Keep socket instance in state
      setSocket(socketInstance);
      
      // Set up key rotation
      const cleanupKeyRotation = scheduleKeyRotation((newPublicKey) => {
        // Notify server and other users about key rotation
        if (socketInstance.connected) {
          socketInstance.emit('keyRotation', { newPublicKey });
        }
      });

      // Cleanup on unmount
      return () => {
        socketInstance.disconnect();
        cleanupKeyRotation();
      };
    }
  }, [isAuthenticated, user, logout]);

  // Handle key exchange requests
  useEffect(() => {
    if (!socket) return;
    
    socket.on('keyExchangeRequest', async ({ userId, username, dhPublicKey }) => {
      try {
        // Get our ECDH keys
        const keys = await getKeys();
        if (!keys) throw new Error('No keys available');
        
        // Compute shared secret
        const sharedSecret = computeSharedSecret(
          keys.ecdhPrivateKey,
          dhPublicKey
        );
        
        // Store session key
        await storeSessionKey(userId, sharedSecret);
        
        // Send our public key back
        socket.emit('keyExchangeResponse', {
          initiatorId: userId,
          dhPublicKey: keys.ecdhPublicKey
        });
        
      } catch (error) {
        console.error('Error handling key exchange request:', error);
      }
    });
    
    socket.on('keyExchangeCompleted', async ({ userId, dhPublicKey }) => {
      try {
        // Get our ECDH keys
        const keys = await getKeys();
        if (!keys) throw new Error('No keys available');
        
        // Compute shared secret
        const sharedSecret = computeSharedSecret(
          keys.ecdhPrivateKey,
          dhPublicKey
        );
        
        // Store session key
        await storeSessionKey(userId, sharedSecret);
        
        // Update pending key exchanges
        setPendingKeyExchanges(prev => {
          const updated = { ...prev };
          delete updated[userId];
          return updated;
        });
        
      } catch (error) {
        console.error('Error completing key exchange:', error);
      }
    });

    return () => {
      socket.off('keyExchangeRequest');
      socket.off('keyExchangeCompleted');
    };
  }, [socket]);

  // Initiate key exchange with a user
  const initiateKeyExchange = async (userId) => {
    try {
      if (!socket || !connected) {
        throw new Error('Socket not connected');
      }
      
      // Get our ECDH keys
      const keys = await getKeys();
      if (!keys) throw new Error('No keys available');
      
      // Add to pending key exchanges
      setPendingKeyExchanges(prev => ({
        ...prev,
        [userId]: true
      }));
      
      // Initiate key exchange
      socket.emit('initiateKeyExchange', {
        receiverId: userId,
        dhPublicKey: keys.ecdhPublicKey
      });
      
    } catch (error) {
      console.error('Error initiating key exchange:', error);
      throw new Error('Failed to initiate key exchange');
    }
  };

  return (
    <SocketContext.Provider
      value={{
        socket,
        connected,
        onlineUsers,
        pendingKeyExchanges,
        initiateKeyExchange
      }}
    >
      {children}
    </SocketContext.Provider>
  );
};

export default SocketContext;
