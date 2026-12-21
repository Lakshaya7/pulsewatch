import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import endpointRoutes from './routes/endpointRoutes.js';
import incidentRoutes from './routes/incidentRoutes.js';
import alertRoutes from './routes/alertRoutes.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

const app = express();

app.use(cors({ origin: process.env.CLIENT_URL || '*' }));
app.use(express.json());

// Health check endpoint
app.get('/api/health', (req, res) => {
  const dbStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  res.status(200).json({
    status: 'ok',
    database: dbStates[mongoose.connection.readyState] || 'unknown',
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

// Core REST API routes
app.use('/api/endpoints', endpointRoutes);
app.use('/api/incidents', incidentRoutes);
app.use('/api/alerts', alertRoutes);

// Express 5 safe 404 & centralized error handling (must stay last)
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
