require('dotenv').config();
const express = require('express');
const https = require('https');
const fs = require('fs');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const socketio = require('socket.io');
const path = require('path');

// Import database configuration
const { connectDB } = require('./config/db');

// Import routes
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const chatRoutes = require('./routes/chats');

// Import socket controller
const socketController = require('./controllers/socketController');

// Initialize Express app
const app = express();

// Security middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/', limiter);

// Connect to database and store connection in app
connectDB()
  .then((db) => {
    console.log('Database connected successfully');
    // Store database connection in app for use in routes
    app.set('db', db);
  })
  .catch(err => {
    console.error('Database connection error:', err);
    process.exit(1);
  });

// Add a health check endpoint
app.get('/api', (req, res) => {
  res.status(200).json({ 
    status: 'success', 
    message: 'API server is running', 
    time: new Date().toISOString() 
  });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/chats', chatRoutes);

// SSL/TLS configuration for HTTPS
const sslOptions = process.env.NODE_ENV === 'production' ? {
  key: fs.readFileSync(path.join(__dirname, 'ssl', 'key.pem')),
  cert: fs.readFileSync(path.join(__dirname, 'ssl', 'cert.pem'))
} : null;

// Start the server with HTTP or HTTPS based on environment
const PORT = process.env.PORT || 5000;
let server;

if (process.env.NODE_ENV === 'production') {
  server = https.createServer(sslOptions, app);
  console.log(`Server running in production mode on port ${PORT}`);
} else {
  server = require('http').createServer(app);
  console.log(`Server running in development mode on port ${PORT}`);
}

// Initialize Socket.io
const io = socketio(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  },
  // Room for encrypted images (client downsizes them to well under this)
  maxHttpBufferSize: 5 * 1024 * 1024
});

// Socket.io connection handling
io.on('connection', (socket) => socketController(io, socket));

server.listen(PORT);

module.exports = { app, server };
