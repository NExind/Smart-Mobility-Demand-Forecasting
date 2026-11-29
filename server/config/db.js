const mongoose = require('mongoose');
const { config } = require('./env');

/**
 * Redacts embedded credentials from a MongoDB URI before logging.
 */
function sanitizeMongoUri(uri) {
  if (!uri) return '(not configured)';
  return String(uri).replace(/:\/\/([^:@/]+):([^@/]+)@/, '://***:***@');
}

async function connectDB(uri = config.mongodbUri) {
  if (!uri) {
    throw new Error('MONGODB_URI is required to connect to MongoDB.');
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000
  });

  if (!config.isTest) {
    console.log(`[MongoDB] Connected (${sanitizeMongoUri(uri)})`);
  }

  return mongoose.connection;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

function getDatabaseHealth() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting'
  };
  const state = mongoose.connection.readyState;
  return {
    connected: state === 1,
    state: states[state] || 'unknown'
  };
}

module.exports = {
  connectDB,
  disconnectDB,
  getDatabaseHealth,
  sanitizeMongoUri
};
