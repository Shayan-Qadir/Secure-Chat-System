import React, { createContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { generateECDHKeyPair, generateECDSAKeyPair, storeKeys } from '../utils/cryptoUtils';
import { API_URL } from '../config';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Check if user is logged in
  useEffect(() => {
    const loadUser = async () => {
      try {
        const token = await AsyncStorage.getItem('token');
        
        if (!token) {
          setLoading(false);
          return;
        }
        
        // Set axios default headers
        axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
        
        // Fetch user data
        const res = await axios.get(`${API_URL}/auth/me`);
        
        setUser(res.data.data);
        setIsAuthenticated(true);
      } catch (err) {
        console.error('Load user error:', err);
        await AsyncStorage.removeItem('token');
        delete axios.defaults.headers.common['Authorization'];
      } finally {
        setLoading(false);
      }
    };
    
    loadUser();
  }, []);

  // Register user
  const register = async (username, email, password) => {
    try {
      setError(null);
      setLoading(true);
      
      // Generate cryptographic keys
      const ecdhKeys = generateECDHKeyPair();
      const ecdsaKeys = generateECDSAKeyPair();
      
      // Register user with public key
      const res = await axios.post(`${API_URL}/auth/register`, {
        username,
        email,
        password,
        publicKey: ecdsaKeys.publicKey
      });
      
      // Store keys securely
      await storeKeys({
        ecdhPrivateKey: ecdhKeys.privateKey,
        ecdhPublicKey: ecdhKeys.publicKey,
        ecdsaPrivateKey: ecdsaKeys.privateKey,
        ecdsaPublicKey: ecdsaKeys.publicKey
      });
      
      // Save token
      await AsyncStorage.setItem('token', res.data.token);
      
      // Set axios default headers
      axios.defaults.headers.common['Authorization'] = `Bearer ${res.data.token}`;
      
      setUser(res.data.user);
      setIsAuthenticated(true);
      
      return res.data;
      
    } catch (err) {
      console.error('Registration error:', err);
      setError(err.response?.data?.message || 'Registration failed');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Login user
  const login = async (email, password, token = null) => {
    try {
      setError(null);
      setLoading(true);
      
      const res = await axios.post(`${API_URL}/auth/login`, {
        email,
        password,
        token
      });
      
      // Check if 2FA is required
      if (res.data.require2FA) {
        return { require2FA: true };
      }
      
      // Save token
      await AsyncStorage.setItem('token', res.data.token);
      
      // Set axios default headers
      axios.defaults.headers.common['Authorization'] = `Bearer ${res.data.token}`;
      
      setUser(res.data.user);
      setIsAuthenticated(true);
      
      return res.data;
      
    } catch (err) {
      console.error('Login error:', err);
      setError(err.response?.data?.message || 'Login failed');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Setup 2FA
  const setup2FA = async () => {
    try {
      setError(null);
      
      const res = await axios.post(`${API_URL}/auth/setup-2fa`);
      return res.data;
      
    } catch (err) {
      console.error('2FA setup error:', err);
      setError(err.response?.data?.message || '2FA setup failed');
      throw err;
    }
  };

  // Verify and enable 2FA
  const verify2FA = async (token) => {
    try {
      setError(null);
      
      const res = await axios.post(`${API_URL}/auth/verify-2fa`, { token });
      
      const updatedUser = { ...user, twoFactorEnabled: true };
      setUser(updatedUser);
      
      return res.data;
      
    } catch (err) {
      console.error('2FA verification error:', err);
      setError(err.response?.data?.message || '2FA verification failed');
      throw err;
    }
  };

  // Logout user
  const logout = async () => {
    try {
      await AsyncStorage.removeItem('token');
      delete axios.defaults.headers.common['Authorization'];
      
      setUser(null);
      setIsAuthenticated(false);
      
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  return (
    <AuthContext.Provider 
      value={{
        isAuthenticated,
        user,
        loading,
        error,
        register,
        login,
        logout,
        setup2FA,
        verify2FA
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export default AuthContext;
