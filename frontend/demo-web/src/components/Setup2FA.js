import { API_BASE } from '../config';
import React, { useState } from 'react';
import axios from 'axios';

const Setup2FA = ({ data, onVerify, onCancel }) => {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const handleVerify = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    
    try {
      await axios.post(API_BASE + '/api/auth/verify-2fa', { token });
      onVerify();
    } catch (err) {
      // warn, not error: Parcel's dev overlay covers the page on console.error
      console.warn('2FA verification error:', err);
      setError(err.response?.data?.message || '2FA verification failed');
    } finally {
      setLoading(false);
    }
  };
  
  return (
    <div className="auth-container">
      <div className="header">
        <h1>Setup Two-Factor Authentication</h1>
      </div>
      
      <div style={{ padding: '20px', textAlign: 'center' }}>
        <p style={{ marginBottom: '20px' }}>
          Scan the QR code below with your authenticator app (like Google Authenticator or Authy).
        </p>
        
        {data && data.qrCode && (
          <div style={{ marginBottom: '20px' }}>
            <img src={data.qrCode} alt="2FA QR Code" style={{ maxWidth: '250px' }} />
          </div>
        )}
        
        <p style={{ marginBottom: '20px' }}>
          Or enter this code manually:
          <br />
          <strong>{data && data.secret}</strong>
        </p>
        
        {error && <div style={{ color: 'red', marginBottom: '15px' }}>{error}</div>}
        
        <form onSubmit={handleVerify}>
          <div className="form-group">
            <label htmlFor="token">Enter the 6-digit code from your app</label>
            <input
              type="text"
              id="token"
              className="form-control"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
              style={{ textAlign: 'center', fontSize: '24px', letterSpacing: '5px' }}
            />
          </div>
          
          <button 
            type="submit" 
            className="btn" 
            disabled={loading}
          >
            {loading ? 'Verifying...' : 'Verify and Enable 2FA'}
          </button>
        </form>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            style={{ marginTop: '12px', background: 'none', border: 'none', color: '#4A90E2', cursor: 'pointer' }}
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
};

export default Setup2FA;
