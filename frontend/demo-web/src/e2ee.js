// End-to-end encryption for the web demo, using the browser's Web Crypto API.
//
// Keys: every account has an ECDH P-256 key pair per browser. The private key is
// created here as a non-extractable CryptoKey and kept in IndexedDB, so it never
// leaves this device (not even JavaScript can read its bytes). Only the public key
// (SPKI, base64) goes to the server, where contacts look it up.
//
// Per contact: ECDH(my private key, their public key) -> HKDF-SHA256 -> AES-256-GCM key.
// Both sides derive the same key without ever sending it.
//
// Per message: AES-256-GCM with a fresh random 12-byte IV. The GCM tag detects any
// change to the ciphertext. The additional data "sender|receiver|type" binds each
// ciphertext to its conversation, so the server can't move it to another chat or
// turn a text into an image without decryption failing.

const subtle = globalThis.crypto?.subtle;
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const HKDF_INFO = new TextEncoder().encode('secure-chat demo v1 message key');
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Web Crypto only exists on secure origins (https:// or localhost)
export const isSupported = () => !!subtle && !!globalThis.indexedDB;

// Base64 in chunks: images and voice notes are megabytes, too big for one apply() call
const toB64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
};
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

// --- Key storage (IndexedDB, one entry per user id) ---

const openDb = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('secure-chat-keys', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('keys');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

const withStore = async (mode, fn) => {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('keys', mode);
    const req = fn(tx.objectStore('keys'));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  });
};

// { privateKey: CryptoKey (non-extractable), publicKey: base64 SPKI }
export const generateKeyPair = async () => {
  const pair = await subtle.generateKey(ECDH, false, ['deriveBits']);
  return { privateKey: pair.privateKey, publicKey: toB64(await subtle.exportKey('spki', pair.publicKey)) };
};

export const saveKeyPair = (userId, keys) => withStore('readwrite', (s) => s.put(keys, String(userId)));
const loadKeyPair = (userId) => withStore('readonly', (s) => s.get(String(userId)));

// Make sure this browser has a key pair for the user, and that the server publishes
// its public key. A new browser gets a new key pair; messages encrypted for an older
// key can't be read here (the private key never left the device it was made on).
export const ensureKeyPair = async (userId, serverPublicKey, uploadPublicKey) => {
  let keys = await loadKeyPair(userId);
  if (!keys) {
    keys = await generateKeyPair();
    await saveKeyPair(userId, keys);
  }
  if (keys.publicKey !== serverPublicKey) await uploadPublicKey(keys.publicKey);
  return keys;
};

// --- Per-contact key and message encryption ---

export const deriveChatKey = async (privateKey, peerPublicKey) => {
  const peer = await subtle.importKey('spki', fromB64(peerPublicKey), ECDH, false, []);
  const secret = await subtle.deriveBits({ name: 'ECDH', public: peer }, privateKey, 256);
  const hkdfKey = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: HKDF_INFO },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
};

const aad = ({ senderId, receiverId, type }) => encoder.encode(`${senderId}|${receiverId}|${type}`);

// Returns { ciphertext, iv } as base64 (ciphertext includes the 16-byte GCM tag)
export const encryptMessage = async (key, plaintext, meta) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(meta) }, key, encoder.encode(plaintext));
  return { ciphertext: toB64(ct), iv: toB64(iv) };
};

// Throws if the key is wrong or the ciphertext, IV or metadata were changed
export const decryptMessage = async (key, ciphertext, iv, meta) => {
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv), additionalData: aad(meta) }, key, fromB64(ciphertext));
  return decoder.decode(pt);
};

// Messages from before this change used CryptoJS with a shared passphrase ("Salted__" prefix)
export const isLegacyCiphertext = (s) => typeof s === 'string' && s.startsWith('U2FsdGVkX1');
