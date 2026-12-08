import { API_BASE } from './config';
import React, { useState, useEffect } from 'react';
import Login from './components/Login';
import Register from './components/Register';
import ChatScreen from './components/ChatScreen';
import Setup2FA from './components/Setup2FA';
import axios from 'axios';
import { isSupported, ensureKeyPair } from './e2ee';

const App = () => {
  const [screen, setScreen] = useState('login');
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [keys, setKeys] = useState(null);         // this browser's E2EE key pair
  const [keyError, setKeyError] = useState('');
  const [twoFAData, setTwoFAData] = useState(null);
  const [serverStatus, setServerStatus] = useState('checking');
  
  // Check server status on load
  useEffect(() => {
    const checkServerStatus = async () => {
      try {
        await axios.get(API_BASE + '/api');
        setServerStatus('connected');
      } catch (error) {
        console.warn('Could not connect to server:', error);
        setServerStatus('disconnected');
      }
    };
    
    // Check once on load (the "Retry Connection" button reloads the page to check again).
    // No polling: every request counts against the backend's 100-per-15-min rate limit,
    // and the chat screen tracks the live connection itself (see ChatScreen).
    checkServerStatus();
  }, []);
  
  // Check if user is already logged in
  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (storedToken) {
      setToken(storedToken);
      fetchUserData(storedToken);
    }
  }, []);
  
  // Set up axios headers when token changes
  useEffect(() => {
    if (token) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    } else {
      delete axios.defaults.headers.common['Authorization'];
    }
  }, [token]);
  
  const fetchUserData = async (authToken) => {
    try {
      const res = await axios.get(API_BASE + '/api/auth/me', {
        headers: {
          Authorization: `Bearer ${authToken}`
        }
      });
      setServerStatus('connected');
      openSession({ ...res.data.data, id: res.data.data._id }, authToken);
    } catch (error) {
      console.warn('Error fetching user data:', error);
      localStorage.removeItem('token');
      setToken(null);
      setScreen('login');
      
      if (!error.response) {
        setServerStatus('disconnected');
      }
    }
  };
  
  // Show the chat once this browser's key pair is loaded (or created on a new browser)
  // and the server has its public key.
  const openSession = async (userData, authToken) => {
    setUser(userData);
    setKeys(null);
    setKeyError('');
    setScreen('chat');
    if (!isSupported()) {
      setKeyError('End-to-end encryption needs a secure page. Open the app over https://');
      return;
    }
    try {
      setKeys(await ensureKeyPair(userData.id, userData.publicKey, (publicKey) =>
        axios.put(API_BASE + '/api/auth/public-key', { publicKey }, {
          headers: { Authorization: `Bearer ${authToken}` }
        })
      ));
    } catch (error) {
      console.warn('Key setup failed:', error);
      setKeyError('Could not set up encryption keys: ' + (error.response?.data?.message || error.message));
    }
  };

  const handleLogin = (userData, authToken) => {
    setToken(authToken);
    localStorage.setItem('token', authToken);
    setServerStatus('connected');
    openSession(userData, authToken);
  };

  const handleRegister = handleLogin;
  
  const handleSetup2FA = (data) => {
    setTwoFAData(data);
    setScreen('setup2fa');
  };
  
  // Ask the backend for a new 2FA secret + QR code, then show the setup screen
  const startSetup2FA = async () => {
    try {
      const res = await axios.post(API_BASE + '/api/auth/setup-2fa', {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      handleSetup2FA(res.data);
    } catch (error) {
      console.warn('Error starting 2FA setup:', error);
      alert(error.response?.data?.message || 'Could not start 2FA setup');
    }
  };

  const handleVerify2FA = () => {
    setUser(prev => ({ ...prev, twoFactorEnabled: true }));
    setScreen('chat');
  };
  
  const handleLogout = () => {
    // The private key stays in IndexedDB on purpose: deleting it would make this
    // account's history unreadable on this browser forever.
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
    setKeys(null);
    setScreen('login');
    delete axios.defaults.headers.common['Authorization'];
  };
  
  // Display a server connection warning if needed
  if (serverStatus === 'disconnected' && screen !== 'chat') {
    return (
      <div className="container">
        <div style={{ 
          maxWidth: '500px', 
          margin: '100px auto', 
          padding: '20px', 
          backgroundColor: '#f8d7da', 
          borderRadius: '5px',
          border: '1px solid #f5c6cb',
          color: '#721c24',
          textAlign: 'center'
        }}>
          <h2>Server Connection Error</h2>
          <p>Could not connect to the backend server at {API_BASE}</p>
          <p>Please make sure the backend server is running and try again.</p>
          <button 
            className="btn" 
            style={{ marginTop: '20px', backgroundColor: '#28a745' }}
            onClick={() => window.location.reload()}
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }
  
  const renderScreen = () => {
    switch (screen) {
      case 'login':
        return <Login 
          onLogin={handleLogin} 
          onSetup2FA={handleSetup2FA} 
          onRegisterClick={() => setScreen('register')}
        />;
      case 'register':
        return <Register 
          onRegister={handleRegister} 
          onLoginClick={() => setScreen('login')}
        />;
      case 'setup2fa':
        return <Setup2FA 
          data={twoFAData}
          onVerify={handleVerify2FA}
          onCancel={() => setScreen('chat')}
        />;
      case 'chat':
        if (keyError || !keys) {
          return (
            <div className="auth-container" style={{ padding: '20px', textAlign: 'center' }}>
              <p>{keyError || 'Setting up end-to-end encryption…'}</p>
              {keyError && <button className="btn" onClick={handleLogout}>Back to login</button>}
            </div>
          );
        }
        return <ChatScreen
          user={user}
          keys={keys}
          onLogout={handleLogout}
          onSetup2FA={startSetup2FA}
        />;
      default:
        return <Login 
          onLogin={handleLogin} 
          onRegisterClick={() => setScreen('register')}
        />;
    }
  };
  
  return (
    <div className="container">
      {renderScreen()}
    </div>
  );
};

export default App;
