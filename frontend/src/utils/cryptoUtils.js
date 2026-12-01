import { NativeModules } from 'react-native';
import 'react-native-crypto';
import { randomBytes, createDiffieHellman, createECDH, createCipheriv, createDecipheriv, createSign, createVerify } from 'crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Generate a new ECDH key pair
export const generateECDHKeyPair = () => {
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    
    return {
      privateKey: ecdh.getPrivateKey('base64'),
      publicKey: ecdh.getPublicKey('base64')
    };
  } catch (error) {
    console.error('Error generating ECDH key pair:', error);
    throw new Error('Failed to generate key pair');
  }
};

// Generate a shared secret using our private key and their public key
export const computeSharedSecret = (ourPrivateKey, theirPublicKey) => {
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(ourPrivateKey, 'base64'));
    
    const sharedSecret = ecdh.computeSecret(Buffer.from(theirPublicKey, 'base64'));
    return sharedSecret;
  } catch (error) {
    console.error('Error computing shared secret:', error);
    throw new Error('Failed to compute shared secret');
  }
};

// Generate ECDSA keys for signing
export const generateECDSAKeyPair = () => {
  try {
    const { publicKey, privateKey } = NativeModules.RNCrypto.generateKeyPair('ec', {
      namedCurve: 'secp256k1'
    });
    
    return { publicKey, privateKey };
  } catch (error) {
    console.error('Error generating ECDSA key pair:', error);
    throw new Error('Failed to generate signing key pair');
  }
};

// Sign data with ECDSA
export const signData = (data, privateKey) => {
  try {
    const sign = createSign('SHA256');
    sign.update(data);
    return sign.sign(privateKey, 'base64');
  } catch (error) {
    console.error('Error signing data:', error);
    throw new Error('Failed to sign data');
  }
};

// Verify signature
export const verifySignature = (data, signature, publicKey) => {
  try {
    const verify = createVerify('SHA256');
    verify.update(data);
    return verify.verify(publicKey, Buffer.from(signature, 'base64'));
  } catch (error) {
    console.error('Error verifying signature:', error);
    throw new Error('Failed to verify signature');
  }
};

// Encrypt data using AES-GCM
export const encryptMessage = (message, sharedSecret) => {
  try {
    // Generate a random IV
    const iv = randomBytes(12); // 12 bytes (96 bits) for GCM mode
    
    // Create cipher
    const cipher = createCipheriv('aes-256-gcm', sharedSecret.slice(0, 32), iv);
    
    // Encrypt the message
    let encrypted = cipher.update(message, 'utf8', 'base64');
    encrypted += cipher.final('base64');
    
    // Get auth tag
    const authTag = cipher.getAuthTag().toString('base64');
    
    return {
      encryptedData: encrypted,
      iv: iv.toString('base64'),
      authTag
    };
  } catch (error) {
    console.error('Error encrypting message:', error);
    throw new Error('Failed to encrypt message');
  }
};

// Decrypt data using AES-GCM
export const decryptMessage = (encryptedData, iv, authTag, sharedSecret) => {
  try {
    // Create decipher
    const decipher = createDecipheriv(
      'aes-256-gcm',
      sharedSecret.slice(0, 32),
      Buffer.from(iv, 'base64')
    );
    
    // Set auth tag
    decipher.setAuthTag(Buffer.from(authTag, 'base64'));
    
    // Decrypt the message
    let decrypted = decipher.update(encryptedData, 'base64', 'utf8');
    decrypted += decipher.final('utf8');
    
    return decrypted;
  } catch (error) {
    console.error('Error decrypting message:', error);
    throw new Error('Failed to decrypt message');
  }
};

// Store keys securely
export const storeKeys = async (keys) => {
  try {
    await AsyncStorage.setItem('keys', JSON.stringify(keys));
  } catch (error) {
    console.error('Error storing keys:', error);
    throw new Error('Failed to store keys');
  }
};

// Retrieve keys
export const getKeys = async () => {
  try {
    const keys = await AsyncStorage.getItem('keys');
    return keys ? JSON.parse(keys) : null;
  } catch (error) {
    console.error('Error retrieving keys:', error);
    throw new Error('Failed to retrieve keys');
  }
};

// Store session keys (shared secrets with other users)
export const storeSessionKey = async (userId, sharedSecret) => {
  try {
    // Get existing session keys
    const sessionKeysString = await AsyncStorage.getItem('sessionKeys');
    const sessionKeys = sessionKeysString ? JSON.parse(sessionKeysString) : {};
    
    // Add or update session key for this user
    sessionKeys[userId] = sharedSecret.toString('base64');
    
    // Store updated session keys
    await AsyncStorage.setItem('sessionKeys', JSON.stringify(sessionKeys));
  } catch (error) {
    console.error('Error storing session key:', error);
    throw new Error('Failed to store session key');
  }
};

// Retrieve session key for a specific user
export const getSessionKey = async (userId) => {
  try {
    const sessionKeysString = await AsyncStorage.getItem('sessionKeys');
    const sessionKeys = sessionKeysString ? JSON.parse(sessionKeysString) : {};
    
    if (!sessionKeys[userId]) {
      return null;
    }
    
    return Buffer.from(sessionKeys[userId], 'base64');
  } catch (error) {
    console.error('Error retrieving session key:', error);
    throw new Error('Failed to retrieve session key');
  }
};

// Rotate keys for forward secrecy
export const rotateKeys = async () => {
  try {
    // Generate new ECDH key pair
    const newEcdhKeys = generateECDHKeyPair();
    
    // Get existing keys
    const existingKeys = await getKeys();
    if (!existingKeys) {
      throw new Error('No existing keys found');
    }
    
    // Store old private key temporarily (for decrypting any messages sent with the old key)
    const oldPrivateKey = existingKeys.ecdhPrivateKey;
    
    // Update keys
    const updatedKeys = {
      ...existingKeys,
      ecdhPrivateKey: newEcdhKeys.privateKey,
      ecdhPublicKey: newEcdhKeys.publicKey,
      previousEcdhPrivateKey: oldPrivateKey,
      keyRotationTimestamp: new Date().toISOString()
    };
    
    // Store updated keys
    await storeKeys(updatedKeys);
    
    return {
      publicKey: newEcdhKeys.publicKey
    };
  } catch (error) {
    console.error('Error rotating keys:', error);
    throw new Error('Failed to rotate keys');
  }
};

// Try to decrypt with current key, and if fails, try with previous key
export const tryDecrypt = async (encryptedData, iv, authTag, sharedSecret, previousSharedSecret = null) => {
  try {
    return decryptMessage(encryptedData, iv, authTag, sharedSecret);
  } catch (error) {
    // If previous shared secret exists, try with it
    if (previousSharedSecret) {
      try {
        return decryptMessage(encryptedData, iv, authTag, previousSharedSecret);
      } catch (secondError) {
        console.error('Failed to decrypt with both current and previous keys:', secondError);
        throw new Error('Failed to decrypt message');
      }
    } else {
      throw error;
    }
  }
};

// Schedule periodic key rotation (every 24 hours)
export const scheduleKeyRotation = (callback) => {
  const ROTATION_INTERVAL = 24 * 60 * 60 * 1000; // 24 hours
  
  // Immediately rotate keys when setting up
  rotateKeys()
    .then(({ publicKey }) => {
      if (callback) callback(publicKey);
    })
    .catch(err => console.error('Initial key rotation failed:', err));
  
  // Set up periodic rotation
  const intervalId = setInterval(async () => {
    try {
      const { publicKey } = await rotateKeys();
      if (callback) callback(publicKey);
    } catch (err) {
      console.error('Scheduled key rotation failed:', err);
    }
  }, ROTATION_INTERVAL);
  
  return () => clearInterval(intervalId); // Return cleanup function
};
