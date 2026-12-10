const mongoose = require('mongoose');
const config = require('./env');
const logger = require('./logger');

let reconnectTimer = null;
let isConnecting = false;

const MONGOOSE_OPTIONS = {
  autoIndex: true,
  serverSelectionTimeoutMS: 10000,
  socketTimeoutMS: 45000,
  heartbeatFrequencyMS: 10000,
  maxPoolSize: 20
};

const DB_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting'
};

const scheduleReconnect = (delayMs = 5000) => {
  if (reconnectTimer || config.nodeEnv === 'test') return;

  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    if (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) {
      return;
    }
    logger.info('Attempting MongoDB reconnection...');
    await connectDB();
  }, delayMs);

  // Prevent timer from keeping process open during graceful shutdown
  if (reconnectTimer.unref) {
    reconnectTimer.unref();
  }
};

const connectDB = async () => {
  if (isConnecting || mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  isConnecting = true;
  let targetUri = config.mongodbUri;

  // If targetUri contains an unconfigured placeholder like <db_username>, fallback to local MongoDB
  if (targetUri.includes('<') && targetUri.includes('>')) {
    logger.warn('Detected unconfigured placeholder in MONGODB_URI. Falling back to local MongoDB: mongodb://127.0.0.1:27017/batchit');
    targetUri = 'mongodb://127.0.0.1:27017/batchit';
  }

  try {
    const conn = await mongoose.connect(targetUri, MONGOOSE_OPTIONS);
    logger.info(`MongoDB Connected successfully: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (error) {
    logger.error(`MongoDB primary connection error: ${error.message}`);

    if (targetUri !== 'mongodb://127.0.0.1:27017/batchit' && config.nodeEnv !== 'production') {
      logger.info('Attempting fallback to local MongoDB: mongodb://127.0.0.1:27017/batchit ...');
      try {
        const localConn = await mongoose.connect('mongodb://127.0.0.1:27017/batchit', MONGOOSE_OPTIONS);
        logger.info(`MongoDB Connected via local fallback: ${localConn.connection.host}/${localConn.connection.name}`);
        return localConn;
      } catch (localErr) {
        logger.error(`Local fallback also failed: ${localErr.message}`);
      }
    }

    // Never exit the process on transient DB failures; schedule background retry instead
    if (config.nodeEnv === 'test') {
      throw error;
    }
    scheduleReconnect(5000);
    return null;
  } finally {
    isConnecting = false;
  }
};

const getDbStatus = () => DB_STATES[mongoose.connection.readyState] || 'unknown';

mongoose.connection.on('error', (err) => {
  logger.error(`MongoDB runtime error: ${err.message}`);
});

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB connection disconnected');
  scheduleReconnect(5000);
});

mongoose.connection.on('reconnected', () => {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  logger.info('MongoDB connection reconnected');
});

module.exports = connectDB;
module.exports.getDbStatus = getDbStatus;
