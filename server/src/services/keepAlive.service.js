const http = require('http');
const https = require('https');
const config = require('../config/env');
const logger = require('../config/logger');

let pingInterval = null;
const PING_EVERY_MS = 10 * 60 * 1000; // 10 minutes (below Render 15m idle sleep threshold)

const pingUrl = (targetUrl) => {
  try {
    const clean = targetUrl.replace(/\/+$/, '');
    const endpoint = clean.endsWith('/api/ping') ? clean : `${clean}/api/ping`;
    const client = endpoint.startsWith('https://') ? https : http;

    const req = client.get(endpoint, { timeout: 10000 }, (res) => {
      // Drain response so sockets return to pool cleanly
      res.resume();
    });

    req.on('error', (err) => {
      logger.warn(`Keep-alive ping warning: ${err.message}`);
    });

    req.on('timeout', () => {
      req.destroy();
    });
  } catch (err) {
    logger.warn(`Keep-alive ping skipped: ${err.message}`);
  }
};

const startKeepAlive = () => {
  if (pingInterval || config.nodeEnv !== 'production' || !config.keepAliveUrl) {
    return;
  }

  logger.info(`Keep-alive pinger enabled for ${config.keepAliveUrl}`);
  pingInterval = setInterval(() => {
    pingUrl(config.keepAliveUrl);
  }, PING_EVERY_MS);

  if (pingInterval.unref) {
    pingInterval.unref();
  }
};

const stopKeepAlive = () => {
  if (pingInterval) {
    clearInterval(pingInterval);
    pingInterval = null;
  }
};

module.exports = { startKeepAlive, stopKeepAlive };
