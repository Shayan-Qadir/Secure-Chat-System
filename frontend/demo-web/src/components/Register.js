import { API_BASE } from '../config';
import React, { useState } from 'react';
import axios from 'axios';
import { isSupported, generateKeyPair, saveKeyPair } from '../e2ee';

const Register = ({ onRegister, onLoginClick }) => {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    
    setLoading(true);
    
    try {
      if (!isSupported()) {
        setError('This browser can\'t do end-to-end encryption here. Open the app over https://');
        return;
      }
      // ECDH P-256 key pair for end-to-end encryption. Only the public key is sent;
      // the private key stays in this browser (IndexedDB).
      const keys = await generateKeyPair();

      const response = await axios.post(API_BASE + '/api/auth/register', {
        username,
        email,
        password,
        publicKey: keys.publicKey
      });
      await saveKeyPair(response.data.user.id, keys);

      onRegister(response.data.user, response.data.token);
    } catch (err) {
      console.warn('Registration error:', err);
      
      if (!err.response) {
        // No response from server - likely a connection issue
        setError('Could not connect to server. Please make sure the backend server is running at ' + API_BASE);
      } else if (err.response.status === 404) {
        // API endpoint not found
        setError('API endpoint not found. Check that the backend API routes are properly configured.');
      } else {
        // Other errors
        setError(err.response?.data?.message || 'Registration failed. Check your inputs and try again.');
      }
    } finally {
      setLoading(false);
    }
  };
  
  return (
    <div className="auth-container">
      <div className="header">
        <h1>Secure Chat</h1>
        <p>Create a new account</p>
      </div>
      
      <form onSubmit={handleSubmit} style={{ padding: '20px' }}>
        {error && (
          <div style={{ 
            color: '#721c24', 
            backgroundColor: '#f8d7da', 
            padding: '10px', 
            borderRadius: '4px', 
            marginBottom: '15px',
            border: '1px solid #f5c6cb'
          }}>
            {error}
          </div>
        )}
        
        <div className="form-group">
          <label htmlFor="username">Username</label>
          <input
            type="text"
            id="username"
            className="form-control"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </div>
        
        <div className="form-group">
          <label htmlFor="email">Email</label>
          <input
            type="email"
            id="email"
            className="form-control"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        
        <div className="form-group">
          <label htmlFor="password">Password</label>
          <input
            type="password"
            id="password"
            className="form-control"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        
        <div className="form-group">
          <label htmlFor="confirmPassword">Confirm Password</label>
          <input
            type="password"
            id="confirmPassword"
            className="form-control"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
        </div>
        
        <button 
          type="submit" 
          className="btn" 
          disabled={loading}
          style={{ width: '100%' }}
        >
          {loading ? 'Processing...' : 'Register'}
        </button>
      </form>
      
      <div className="auth-links">
        <p>Already have an account? <span className="auth-link" onClick={onLoginClick}>Login</span></p>
      </div>
      
      {/* Add demo mode indicator */}
      <div style={{ padding: '0 20px 20px', textAlign: 'center', fontSize: '12px', color: '#666' }}>
        <p>Demo Mode - For classroom demonstration only</p>
      </div>
    </div>
  );
};

export default Register;
