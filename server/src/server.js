// Load environment variables from server/.env before starting services
import dotenv from 'dotenv';
dotenv.config();

import dns from 'node:dns';
import mongoose from 'mongoose';
import app from './app.js';
import { connectDB } from './config/db.js';
import { startScheduler, stopScheduler } from './services/monitorService.js';
import { getConfiguredWebhookChannels } from './services/webhookService.js';

// Prefer IPv4 when DNS returns both A and AAAA records so fetch() does not
// stall on networks with broken or blackholed IPv6 routing (still falls back
// to IPv6 for IPv6-only hosts).
try {
  dns.setDefaultResultOrder?.('ipv4first');
} catch {
  // Ignore on runtimes that disallow changing DNS result order
}

// Server configuration (defaults to 5001 to avoid macOS AirPlay conflict on 5000)
const PORT = Number(process.env.PORT) || 5001;
const SHUTDOWN_TIMEOUT_MS = 10000;

let server = null;
let shuttingDown = false;

/**
 * Gracefully stops the cron poller, closes open HTTP connections,
 * and disconnects from MongoDB before exiting.
 *
 * @param {string} signal - Signal or failure label triggering shutdown.
 * @param {number} [exitCode=0] - Process exit code after cleanup completes.
 */
const shutdown = async (signal, exitCode = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`\nReceived ${signal}. Shutting down PulseWatch gracefully...`);
  stopScheduler();

  // Safety timeout in case a lingering socket prevents a clean exit
  const forceExitTimer = setTimeout(() => {
    console.error('Forced exit after shutdown timeout.');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  try {
    if (server && server.listening) {
      // Force-close any remaining open connections if they don't drain quickly
      const closeAllTimer = setTimeout(() => {
        server.closeAllConnections?.();
      }, 2000);
      closeAllTimer.unref();

      try {
        await new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
          // Immediately drop idle HTTP keep-alive sockets (e.g. open browser tabs)
          server.closeIdleConnections?.();
        });
      } finally {
        clearTimeout(closeAllTimer);
      }
      console.log('HTTP server closed.');
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
      console.log('MongoDB connection closed.');
    }

    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  } catch (error) {
    clearTimeout(forceExitTimer);
    console.error('Error during graceful shutdown:', error.message);
    process.exit(1);
  }
};

// Handle termination signals cleanly (Ctrl+C and container/process stops)
process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));

/**
 * Connects to MongoDB, starts the Express HTTP listener, optionally launches
 * the background monitoring scheduler, and logs configured webhook channel
 * names only (never exposing secret URLs or topic names).
 */
const startServer = async () => {
  try {
    await connectDB();

    server = app.listen(PORT, () => {
      console.log(`PulseWatch server running on http://localhost:${PORT}`);

      if (process.env.ENABLE_SCHEDULER !== 'false') {
        startScheduler();
      }

      // Safe to call here because dotenv.config() has already loaded process.env
      try {
        const webhookChannels = getConfiguredWebhookChannels();
        console.log(
          `[Webhook] Away-from-dashboard channels: ${
            webhookChannels.length > 0
              ? webhookChannels.join(', ')
              : 'none configured'
          }`
        );
      } catch (webhookError) {
        console.warn(
          '[Webhook] Could not inspect configured channels:',
          webhookError.message
        );
      }
    });

    // Catch port conflicts (e.g. EADDRINUSE) or listener errors cleanly
    server.on('error', (error) => {
      console.error('HTTP server error:', error.message);
      shutdown('SERVER_ERROR', 1);
    });
  } catch (error) {
    console.error('Failed to start PulseWatch server:', error.message);
    process.exit(1);
  }
};

startServer();