# Secure Chat System

A secure cross-platform messaging application that uses Diffie-Hellman key exchange, AES-GCM encryption, ECDSA signatures for authentication, and implements forward secrecy.

## Features

- End-to-end encryption using AES-GCM
- Secure key exchange using Diffie-Hellman/ECDH
- Message authentication with ECDSA digital signatures
- Two-factor authentication (2FA) support
- Forward secrecy with periodic key rotation
- Self-destructing messages
- Real-time communication using WebSockets (Socket.io)
- JWT-based authentication
- Cross-platform with React Native

## Project Structure

- `/frontend` - React Native mobile application
- `/backend` - Node.js Express server

## Prerequisites

- Node.js (v14.x or later)
  <!-- - MongoDB (v4.x or later)--> or SQLite (for simpler setup) -->
  <!-- - React Native development environment
    - Android Studio/SDK or Xcode (for iOS)
    - JDK 11 -->

## Setup & Installation

### Backend Setup

1. Navigate to the backend directory:

   ```
   cd backend
   ```

2. Install dependencies:

   ```
   npm install
   ```

3. Configure environment variables:
   - Rename `.env.example` to `.env` and configure:
     ```
     PORT=5000
     DB_TYPE=sqlite  # or mongodb
     MONGO_URI=mongodb://localhost:27017/secure-chat  # only needed if using mongodb
     JWT_SECRET=your_secure_random_string
     JWT_EXPIRE=24h
     NODE_ENV=development
     ```

4. Database options:

   #### Option A: SQLite (Recommended for demonstrations)

   ```
   # No additional setup required! SQLite file will be created automatically.
   # Make sure you have the following in package.json:
   # "dependencies": { "sqlite3": "^5.0.2", "sequelize": "^6.6.5" }
   ```

   <!--
      #### Option B: MongoDB
      ```
      # Using mongod directly
      mongod --dbpath /path/to/data/directory

      # Or using a service
      sudo systemctl start mongodb
      ```

      #### Option C: JSON File Storage (Simplest option)
      ```
      # Edit .env to set:
      # DB_TYPE=json
      # This will store data in JSON files in the /backend/data directory
      # No database setup needed!
      ``` -->

5. Start the backend server:
   ```
   npm run dev
   ```

### Simple Front-End Demo Options

For quick classroom demonstrations without setting up the full React Native environment:

#### Option 1: Web-based Demo Interface (Simplest)

1. Create a simple web version for demonstration:
   ```
   cd frontend/demo-web
   npm install
   npm start
   ```
   This will launch a browser-based version of the app at http://localhost:3000

<!-- #### Option 2: Use Expo Go

1. Install Expo CLI:
   ```
   npm install -g expo-cli
   ```

2. Navigate to the frontend directory:
   ```
   cd frontend
   ```

3. Start Expo:
   ```
   expo start
   ```

4. Use your mobile device:
   - Install the "Expo Go" app from App Store (iOS) or Play Store (Android)
   - Scan the QR code shown in your terminal or browser
   - The app will load directly on your phone without complex setup


### Frontend Setup (Full Development)

1. Navigate to the frontend directory:
   ```
   cd frontend
   ```

2. Install dependencies:
   ```
   npm install
   ```

3. Install pods (iOS only):
   ```
   cd ios && pod install && cd ..
   ```

4. Configure the application:
   - Make sure the `API_URL` and `SOCKET_URL` in `src/config.js` point to your backend server

5. Start Metro bundler:
   ```
   npm start
   ```

6. Run the application:
   ```
   # For Android
   npm run android

   # For iOS
   npm run ios
   ``` -->

## Security Considerations

- The application uses ECDH for key exchange and AES-GCM for authenticated encryption
- Key rotation happens automatically every 24 hours to maintain forward secrecy
- Message expiration functionality allows for ephemeral messages
- Two-factor authentication adds an extra layer of security
- All WebSocket connections are authenticated and encrypted

## Development Notes

- For production deployment, enable HTTPS on the backend server
- Generate proper SSL/TLS certificates and store them in the `/backend/ssl` directory
- Update `NODE_ENV` to "production" in the backend `.env` file

# To start it again later (e.g. after a reboot):

- Open Docker Desktop, then run docker start secure-chat-mongo.
- In backend, run npm start.
- In frontend/demo-web, run npm start.
