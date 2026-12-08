# Secure Chat Web Demo

This is a simplified web-based demo of the Secure Chat application for classroom demonstrations.

## Features

- Simplified authentication flow
- Basic chat interface
- End-to-end encryption with Web Crypto: ECDH P-256 + HKDF + AES-256-GCM (see `src/e2ee.js`)
- Real-time messaging with Socket.io

## Setup

1. Install dependencies:
   ```
   npm install
   ```

2. Start the development server:
   ```
   npm start
   ```

3. Open your browser to `http://localhost:1234`

## Notes

- This is a classroom demo, not a production messenger
- Must be opened over `https://` (or `localhost`): Web Crypto and the microphone only work on secure pages
- Private keys live in this browser's IndexedDB. Clearing site data, or logging in on another browser, means older messages can't be read there
- See "Security Considerations" in the main README for what this does and doesn't protect against
