import { API_BASE } from '../config';
import React, { useState } from 'react';
import axios from 'axios';

const Login = ({ onLogin, onSetup2FA, onRegisterClick }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token2FA, setToken2FA] = useState('');
  const [requires2FA, setRequires2FA] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    
    try {
      // First check if the server is reachable
      await axios.get(API_BASE + '/api');
      
      const response = await axios.post(API_BASE + '/api/auth/login', {
        email,
        password,
        token: requires2FA ? token2FA : undefined
      });
      
      if (response.data.require2FA) {
        setRequires2FA(true);
        setLoading(false);
        return;
      }
      
      onLogin(response.data.user, response.data.token);
    } catch (err) {
      // warn, not error: Parcel's dev overlay covers the page on console.error
      console.warn('Login error:', err);
      
      if (!err.response) {
        // No response from server - likely a connection issue
        setError('Could not connect to server. Please make sure the backend server is running at ' + API_BASE);
      } else if (err.response.status === 404) {
        // API endpoint not found
        setError('API endpoint not found. Check that the backend API routes are properly configured.');
      } else {
        // Other errors
        setError(err.response?.data?.message || 'Login failed. Check your credentials and try again.');
      }
    } finally {
      setLoading(false);
    }
  };
  
  return (
    <div className="auth-container">
      <div className="header">
        <h1>Secure Chat</h1>
        <p>Login to your account</p>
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
        
        {!requires2FA ? (
          <>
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
          </>
        ) : (
          <div className="form-group">
            <label htmlFor="token2FA">Enter 2FA Code</label>
            <input
              type="text"
              id="token2FA"
              className="form-control"
              value={token2FA}
              onChange={(e) => setToken2FA(e.target.value)}
              required
            />
          </div>
        )}
        
        <button 
          type="submit" 
          className="btn" 
          disabled={loading}
          style={{ width: '100%' }}
        >
          {loading ? 'Processing...' : requires2FA ? 'Verify' : 'Login'}
        </button>
      </form>
      
      <div className="auth-links">
        <p>Don't have an account? <span className="auth-link" onClick={onRegisterClick}>Register</span></p>
      </div>
      
      {/* Add status indicator */}
      <div style={{ padding: '0 20px 20px', textAlign: 'center', fontSize: '12px', color: '#666' }}>
        <p>Demo Mode - For classroom demonstration only</p>
        <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <span style={{ 
            width: '10px', 
            height: '10px', 
            borderRadius: '50%', 
            backgroundColor: loading ? '#f0ad4e' : '#5cb85c', 
            display: 'inline-block',
            marginRight: '5px'
          }}></span>
          <span>Backend Status: {loading ? 'Checking...' : 'Connected'}</span>
        </div>
      </div>
    </div>
  );
};

export default Login;
