import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import app from './app.js';
import { connectDB } from './config/db.js';
import { startScheduler, stopScheduler } from './services/monitorService.js';

const PORT = process.env.PORT || 5001;
let server = null;
let shuttingDown = false;

const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`\nReceived ${signal}. Shutting down PulseWatch gracefully...`);
  stopScheduler();

  // Safety timeout in case an open connection hangs during exit
  const forceExitTimer = setTimeout(() => {
    console.error('Forced exit after shutdown timeout.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      console.log('HTTP server closed.');
    }

    await mongoose.connection.close();
    console.log('MongoDB connection closed.');
    process.exit(0);
  } catch (error) {
    console.error('Error during graceful shutdown:', error.message);
    process.exit(1);
  }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

const startServer = async () => {
  await connectDB();

  server = app.listen(PORT, () => {
    console.log(`PulseWatch server running on http://localhost:${PORT}`);
    if (process.env.ENABLE_SCHEDULER !== 'false') {
      startScheduler();
    }
  });
};

startServer();