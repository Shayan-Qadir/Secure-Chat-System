const crypto = require('crypto');

// Generate Diffie-Hellman parameters
exports.generateDHParams = () => {
  const dhGroup = crypto.getDiffieHellman('modp14'); // 2048-bit MODP Group
  return dhGroup;
};

// Generate ECDSA key pair for signing/verification
exports.generateECDSAKeyPair = () => {
  return crypto.generateKeyPairSync('ec', {
    namedCurve: 'secp256k1',
    publicKeyEncoding: {
      type: 'spki',
      format: 'pem'
    },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem'
    }
  });
};

// Sign data with ECDSA private key
exports.signData = (data, privateKey) => {
  const sign = crypto.createSign('SHA256');
  sign.update(data);
  sign.end();
  return sign.sign(privateKey, 'base64');
};

// Verify signature with ECDSA public key
exports.verifySignature = (data, signature, publicKey) => {
  const verify = crypto.createVerify('SHA256');
  verify.update(data);
  verify.end();
  return verify.verify(publicKey, Buffer.from(signature, 'base64'));
};

// Encrypt data using AES-GCM
exports.encryptWithAES = (data, key) => {
  const iv = crypto.randomBytes(12); // 96 bits IV for GCM
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  
  let encrypted = cipher.update(data, 'utf8', 'base64');
  encrypted += cipher.final('base64');
  
  // Get authentication tag
  const authTag = cipher.getAuthTag().toString('base64');
  
  return {
    encryptedData: encrypted,
    iv: iv.toString('base64'),
    authTag
  };
};

// Decrypt data using AES-GCM
exports.decryptWithAES = (encryptedData, iv, authTag, key) => {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(iv, 'base64')
  );
  
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  
  let decrypted = decipher.update(encryptedData, 'base64', 'utf8');
  decrypted += decipher.final('utf8');
  
  return decrypted;
};

// Generate a secure random key
exports.generateSecureKey = (length = 32) => {
  return crypto.randomBytes(length);
};
