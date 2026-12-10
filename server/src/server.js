const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const { Server } = require('socket.io');

const config = require('./config/env');
const connectDB = require('./config/db');
const logger = require('./config/logger');
const routes = require('./routes');
const errorHandler = require('./middleware/error.middleware');
const { apiLimiter } = require('./middleware/rateLimiter.middleware');
const { uploadsDir } = require('./middleware/upload.middleware');
const { initSocket } = require('./sockets/socket');
const { startKeepAlive, stopKeepAlive } = require('./services/keepAlive.service');

const app = express();
const server = http.createServer(app);

// Render, Railway, and Nginx sit behind a reverse proxy
app.set('trust proxy', 1);

// Prevent 502 Bad Gateway disconnects behind cloud load balancers
server.keepAliveTimeout = 120000;
server.headersTimeout = 120000;

// Initialize Socket.IO
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => callback(null, true),
    credentials: true,
    methods: ['GET', 'POST']
  },
  pingTimeout: 60000,
  pingInterval: 25000
});

// Attach io instance to express app
app.set('io', io);
initSocket(io);

// Security Headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);

// CORS configuration (allow local IP, mobile and web origins)
app.use(
  cors({
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Device-Id', 'X-Device-Name', 'X-Platform']
  })
);

// Standard Body Parsers & Cookies
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(cookieParser());

// Static Media Files serving
app.use('/uploads', express.static(uploadsDir));

// Apply general API Rate Limiting to /api
app.use('/api', apiLimiter);

// Mount API routes
app.use('/api', routes);

// Centralized error handling
app.use(errorHandler);

const registerProcessHandlers = () => {
  process.on('unhandledRejection', (reason) => {
    const message = reason instanceof Error ? reason.stack || reason.message : String(reason);
    logger.error(`Unhandled Promise Rejection: ${message}`);
  });

  process.on('uncaughtException', (err) => {
    logger.error(`Uncaught Exception: ${err.stack || err.message}`);
  });

  const gracefulShutdown = async (signal) => {
    logger.info(`${signal} received. Closing BatchiT server gracefully...`);
    stopKeepAlive();
    io.close();
    server.close(async () => {
      try {
        await mongoose.connection.close();
      } catch (err) {
        logger.error(`Error closing MongoDB connection: ${err.message}`);
      }
      process.exit(0);
    });

    setTimeout(() => {
      logger.warn('Forced shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
};

// Start server
const startServer = async () => {
  registerProcessHandlers();

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      logger.error(`Port ${config.port} is already in use.`);
    } else {
      logger.error(`HTTP Server error: ${err.message}`);
    }
  });

  // Bind HTTP port immediately so cloud health checks succeed while DB finishes connecting
  server.listen(config.port, '0.0.0.0', () => {
    logger.info(`⚡ BatchiT Server running on 0.0.0.0:${config.port} in ${config.nodeEnv} mode`);
    logger.info(`🚀 API Endpoint: http://localhost:${config.port}/api`);
    startKeepAlive();
  });

  await connectDB();
};

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

module.exports = { app, server };
