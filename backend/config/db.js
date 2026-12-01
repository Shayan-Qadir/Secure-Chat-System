require('dotenv').config();
const mongoose = require('mongoose');
const { Sequelize } = require('sequelize');
const { Low } = require('lowdb');
const { JSONFile } = require('lowdb/node');
const fs = require('fs-extra');
const path = require('path');

// Database type from environment variable
const DB_TYPE = process.env.DB_TYPE || 'mongodb';

// Create data directory if using JSON file storage
if (DB_TYPE === 'json') {
  const dataDir = path.join(__dirname, '../data');
  fs.ensureDirSync(dataDir);
}

// Connect to the appropriate database
const connectDB = async () => {
  try {
    switch (DB_TYPE) {
      case 'mongodb':
        await mongoose.connect(process.env.MONGO_URI);
        console.log('MongoDB Connected');
        return { type: 'mongodb', connection: mongoose.connection };

      case 'sqlite':
        const sequelize = new Sequelize({
          dialect: 'sqlite',
          storage: path.join(__dirname, '../data/database.sqlite'),
          logging: false
        });
        
        // Test the connection
        await sequelize.authenticate();
        console.log('SQLite Connected');
        
        // Sync all models
        await sequelize.sync();
        return { type: 'sqlite', connection: sequelize };

      case 'json':
        // Create DB files if they don't exist
        const usersAdapter = new JSONFile(path.join(__dirname, '../data/users.json'));
        const messagesAdapter = new JSONFile(path.join(__dirname, '../data/messages.json'));
        
        const usersDb = new Low(usersAdapter);
        const messagesDb = new Low(messagesAdapter);
        
        // Initialize data
        await usersDb.read();
        await messagesDb.read();
        
        // Set default data if needed
        usersDb.data ||= { users: [] };
        messagesDb.data ||= { messages: [] };
        
        await usersDb.write();
        await messagesDb.write();
        
        console.log('JSON File Storage Connected');
        return { 
          type: 'json', 
          connection: {
            users: usersDb,
            messages: messagesDb
          }
        };

      default:
        throw new Error(`Unsupported database type: ${DB_TYPE}`);
    }
  } catch (err) {
    console.error(`Database connection error: ${err.message}`);
    process.exit(1);
  }
};

module.exports = { connectDB, DB_TYPE };
