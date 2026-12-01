# Secure Chat System

A secure messaging application that uses Diffie-Hellman key exchange, AES-GCM encryption, ECDSA signatures for authentication, and implements forward secrecy.

## Features

- End-to-end encryption using AES-GCM
- Secure key exchange using Diffie-Hellman/ECDH
- Message authentication with ECDSA digital signatures
- Two-factor authentication (2FA) support
- Forward secrecy with periodic key rotation
- Self-destructing messages
- Encrypted image messages (resized in the browser, with download)
- Encrypted voice messages (record, play back with waveform)
- Real-time communication using WebSockets (Socket.io)
- JWT-based authentication
- Works on phones over the local network (responsive web UI)

## Project Structure

| Folder | What it is |
|---|---|
| `backend/` | Node.js + Express API and Socket.io server (port **5000**) |
| `frontend/demo-web/` | React web app, served by Parcel over HTTPS (port **1234**) |
| MongoDB | Database, run in **Docker** (port **27017**) |

The web app forwards `/api` and `/socket.io` to the backend (see `frontend/demo-web/.proxyrc.json`), so the browser only ever talks to port 1234.

## Prerequisites

- **Node.js** 18 or later (developed on v22)
- **Docker Desktop**: runs MongoDB, so you don't have to install it
- **Git**. On Windows, Git Bash also provides `openssl`, which is needed once to create the HTTPS certificate

---

## Quick start (Windows): one click

With Node.js, Docker Desktop and Git installed, **double-click `start.bat`** in the project folder. It:

1. Starts Docker Desktop if it isn't running, and waits for it
2. Starts the MongoDB container (creates it on the very first run)
3. Does any missing first-time setup: creates `backend/.env` with a random JWT secret, runs `npm install`, and creates the HTTPS certificate (regenerated automatically if your network IP changes)
4. Opens the backend and the web app in two windows, **"Secure Chat - Backend"** and **"Secure Chat - Web app"**
5. Opens https://localhost:1234 and prints the addresses to use on a phone

To stop, close those two windows. MongoDB keeps running in Docker; stop it with `docker stop secure-chat-mongo` if you like.

If something is already running (e.g. you started the backend yourself), `start.bat` leaves it alone and only starts what's missing. From a terminal you can also run `powershell -ExecutionPolicy Bypass -File start.ps1`.

The sections below explain the same steps manually, for macOS/Linux or if you prefer to run things yourself.

---

## First-time setup

Do these steps once, after cloning the repository.

### 1. Start MongoDB in Docker

Open **Docker Desktop** and wait until it says it is running. Then, in a terminal:

```bash
docker run -d --name secure-chat-mongo -p 27017:27017 -v secure-chat-mongo-data:/data/db mongo:7
```

What this does:

- `--name secure-chat-mongo`: names the container so you can start and stop it later by name
- `-p 27017:27017`: makes MongoDB reachable at `localhost:27017`
- `-v secure-chat-mongo-data:/data/db`: keeps the data in a Docker volume, so users and messages survive restarts
- `mongo:7`: the MongoDB image. It is downloaded automatically the first time

Check that it is running:

```bash
docker ps
```

You should see `secure-chat-mongo` with status `Up`.

### 2. Set up the backend

```bash
cd backend
npm install
```

Create `backend/.env` by copying `backend/.env.example`, then edit it:

```env
PORT=5000
DB_TYPE=mongodb
MONGO_URI=mongodb://localhost:27017/secure-chat
JWT_SECRET=change_this_to_a_long_random_string
JWT_EXPIRE=24h
NODE_ENV=development
```

> `DB_TYPE` must be `mongodb`. The data models are written for MongoDB (Mongoose).
> Keep `NODE_ENV=development`. `production` makes the backend expect its own SSL files in `backend/ssl/`.

### 3. Set up the web app

```bash
cd frontend/demo-web
npm install
```

### 4. Create the HTTPS certificate (once)

The web app runs over HTTPS because browsers only allow microphone access (voice messages) on secure pages. Create a self-signed certificate. Run this from `frontend/demo-web` in **Git Bash** (Windows), or in any macOS/Linux terminal:

```bash
mkdir -p .cert
MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
  -keyout .cert/key.pem -out .cert/cert.pem \
  -subj "/CN=Secure Chat Dev" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:192.168.1.50"
```

Replace `192.168.1.50` with your computer's local IP address, so phones on the same network can connect (see [Using it on a phone](#using-it-on-a-phone)). You can list several, e.g. `IP:192.168.1.50,IP:172.20.10.3`.

The `.cert/` folder is git-ignored. Every computer needs its own certificate.

---

## Starting the project

Use **three things**, in this order: Docker, then the backend, then the web app.

### 1. MongoDB (Docker)

Make sure **Docker Desktop is open and running**, then:

```bash
docker start secure-chat-mongo
```

(Only needed after a reboot or after Docker Desktop was closed. If `docker ps` already shows it `Up`, skip this.)

### 2. Backend (terminal 1)

```bash
cd backend
npm run dev
```

Wait for:

```
Server running in development mode on port 5000
MongoDB Connected
Database connected successfully
```

`npm run dev` restarts the server automatically when you change backend code. Use `npm start` to run it without auto-restart.

### 3. Web app (terminal 2)

```bash
cd frontend/demo-web
npm start
```

Wait for `Server running at https://0.0.0.0:1234` and `Built in ...`.

### 4. Open it

Go to **https://localhost:1234**

The browser will warn that the connection is not private. This is expected with a self-signed certificate. Click **Advanced → Proceed to localhost**. The connection is still encrypted.

To try the chat, register two users, one in a normal window and one in a private/incognito window. Users only appear in each other's contact list while both are online.

### Stopping

- Press `Ctrl + C` in the backend and web app terminals.
- Stop MongoDB (optional): `docker stop secure-chat-mongo`. Your data is kept.

---

## Using it on a phone

1. Connect the phone to the **same Wi-Fi/hotspot** as the computer.
2. Find the computer's IP address:
   - Windows: `ipconfig`, then look at the **IPv4 Address** of your Wi-Fi adapter
   - macOS/Linux: `ipconfig getifaddr en0` / `hostname -I`
3. Make sure that IP is in the certificate (step 4 of setup). If not, re-run that command with the IP added and restart the web app.
4. On the phone, open **https://YOUR-IP:1234**, e.g. `https://192.168.1.50:1234`, and accept the certificate warning (**Advanced → Proceed**, or on iPhone **Show Details → visit this website**).

If the page does not load, allow Node.js through the computer's firewall for private networks.

---

## Docker cheat sheet

| Task | Command |
|---|---|
| Is MongoDB running? | `docker ps` |
| Start it (after reboot) | `docker start secure-chat-mongo` |
| Stop it | `docker stop secure-chat-mongo` |
| See its logs | `docker logs secure-chat-mongo` |
| Open a Mongo shell | `docker exec -it secure-chat-mongo mongosh secure-chat` |
| List users (in the shell) | `db.users.find({}, {username: 1, email: 1})` |
| Count messages (in the shell) | `db.messages.countDocuments()` |
| **Delete all data** and start fresh | `docker rm -f secure-chat-mongo` then `docker volume rm secure-chat-mongo-data`, then repeat setup step 1 |

---

## Troubleshooting

| Problem | Cause and fix |
|---|---|
| `Cannot connect to the Docker daemon` / `failed to connect to the docker API` | Docker Desktop isn't running. Open it, wait until it's ready, then retry. |
| Backend prints `Database connection error` / `ECONNREFUSED 27017` | MongoDB isn't running. Run `docker start secure-chat-mongo`. |
| `EADDRINUSE` / `[nodemon] app crashed` right after starting | Port 5000 (backend) or 1234 (web app) is already used, usually by a copy already running in another terminal. Close it, or find it with `netstat -ano \| findstr :5000` and end that PID in Task Manager. |
| `docker run` says the name `secure-chat-mongo` is already in use | The container already exists. Use `docker start secure-chat-mongo` instead. |
| Web app fails to start with an error about `.cert/cert.pem` | The certificate hasn't been created yet. Do setup step 4. |
| "Server Connection Error" in the app | The backend isn't running, or it crashed. Check terminal 1. |
| Voice button says "Voice messages need HTTPS" | You opened `http://`. Use `https://`. |
| Phone can't load the page | Same network? Using `https://` and the right IP? IP included in the certificate? Firewall allows Node.js? |
| Old version of the page after code changes | Hard-refresh with `Ctrl + Shift + R`. If it persists, stop the web app, delete `frontend/demo-web/.parcel-cache`, and start it again. |

---

## Security Considerations

- The application uses ECDH for key exchange and AES-GCM for authenticated encryption
- Key rotation happens automatically every 24 hours to maintain forward secrecy
- Message expiration functionality allows for ephemeral messages
- Two-factor authentication adds an extra layer of security
- All WebSocket connections are authenticated and encrypted

## Development Notes

- The HTTPS certificate in `frontend/demo-web/.cert/` is for local development only
- For production deployment, enable HTTPS on the backend server, store proper SSL/TLS certificates in `/backend/ssl`, and set `NODE_ENV=production` in `backend/.env`
- Never commit `backend/.env`. It contains your JWT secret
