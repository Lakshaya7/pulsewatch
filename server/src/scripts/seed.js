import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import Endpoint from '../models/Endpoint.js';
import CheckLog from '../models/CheckLog.js';
import Incident from '../models/Incident.js';

const sampleEndpoints = [
  {
    name: 'GitHub Public API',
    url: 'https://api.github.com',
    method: 'GET',
    intervalSeconds: 60,
    timeoutMs: 5000,
    expectedStatus: 200,
    currentStatus: 'up',
    consecutiveFailures: 0,
    lastResponseTimeMs: 142,
  },
  {
    name: 'JSONPlaceholder Posts',
    url: 'https://jsonplaceholder.typicode.com/posts/1',
    method: 'GET',
    intervalSeconds: 60,
    timeoutMs: 5000,
    expectedStatus: 200,
    currentStatus: 'up',
    consecutiveFailures: 0,
    lastResponseTimeMs: 96,
  },
  {
    name: 'HTTPBin Slow Endpoint',
    url: 'https://httpbin.org/delay/2',
    method: 'GET',
    intervalSeconds: 300,
    timeoutMs: 5000,
    expectedStatus: 200,
    currentStatus: 'degraded',
    consecutiveFailures: 0,
    lastResponseTimeMs: 2150,
  },
  {
    name: 'HTTPBin Simulated Outage (503)',
    url: 'https://httpbin.org/status/503',
    method: 'GET',
    intervalSeconds: 60,
    timeoutMs: 5000,
    expectedStatus: 200,
    currentStatus: 'down',
    consecutiveFailures: 3,
    lastResponseTimeMs: 310,
  },
];

const buildHistoryLogs = (endpoint, count = 15) => {
  const logs = [];
  const now = Date.now();

  for (let i = count - 1; i >= 0; i -= 1) {
    const checkedAt = new Date(now - i * 5 * 60 * 1000); // every 5 mins

    if (endpoint.currentStatus === 'down' && i < 3) {
      logs.push({
        endpointId: endpoint._id,
        statusCode: 503,
        responseTimeMs: 280 + Math.floor(Math.random() * 120),
        isUp: false,
        errorMessage: 'Expected HTTP 200 but received 503',
        checkedAt,
      });
    } else if (endpoint.currentStatus === 'degraded') {
      logs.push({
        endpointId: endpoint._id,
        statusCode: 200,
        responseTimeMs: 1950 + Math.floor(Math.random() * 450),
        isUp: true,
        errorMessage: null,
        checkedAt,
      });
    } else {
      logs.push({
        endpointId: endpoint._id,
        statusCode: 200,
        responseTimeMs: 85 + Math.floor(Math.random() * 110),
        isUp: true,
        errorMessage: null,
        checkedAt,
      });
    }
  }

  return logs;
};

const runSeed = async () => {
  try {
    await connectDB();
    await Promise.all([Endpoint.init(), CheckLog.init(), Incident.init()]);

    console.log('Clearing existing PulseWatch demo data...');
    await Promise.all([
      CheckLog.deleteMany({}),
      Incident.deleteMany({}),
      Endpoint.deleteMany({}),
    ]);

    const now = new Date();
    const endpointsToInsert = sampleEndpoints.map((ep) => ({
      ...ep,
      lastCheckedAt: now,
    }));

    const createdEndpoints = await Endpoint.insertMany(endpointsToInsert);

    const allLogs = createdEndpoints.flatMap((ep) => buildHistoryLogs(ep));
    await CheckLog.insertMany(allLogs);

    const downEndpoint = createdEndpoints.find((ep) => ep.currentStatus === 'down');
    if (downEndpoint) {
      await Incident.create({
        endpointId: downEndpoint._id,
        status: 'open',
        startedAt: new Date(Date.now() - 10 * 60 * 1000),
        failureReason: '3 consecutive failures: Expected HTTP 200 but received 503',
        rootCauseNotes: '',
      });
    }

    console.log(
      `Seed complete! Inserted ${createdEndpoints.length} endpoints, ${allLogs.length} check logs, and 1 open incident.`
    );
  } catch (error) {
    console.error('Seed failed:', error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
    console.log('MongoDB connection closed.');
  }
};

runSeed();
