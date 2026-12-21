import {
  describe,
  test,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
} from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import Endpoint from '../src/models/Endpoint.js';
import CheckLog from '../src/models/CheckLog.js';
import Incident from '../src/models/Incident.js';
import AlertEvent from '../src/models/AlertEvent.js';
import {
  connectTestDB,
  clearTestDB,
  disconnectTestDB,
} from './setup/testDb.js';

beforeAll(async () => {
  await connectTestDB();
});

beforeEach(async () => {
  await clearTestDB();
});

afterAll(async () => {
  await disconnectTestDB();
});

describe('Health & Error Handling', () => {
  test('GET /api/health returns connected status', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
    expect(typeof res.body.uptimeSeconds).toBe('number');
  });

  test('Unknown route returns JSON 404', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/Route not found/i);
  });

  test('Malformed JSON payload returns 400', async () => {
    const res = await request(app)
      .post('/api/endpoints')
      .set('Content-Type', 'application/json')
      .send('{"name":"Broken JSON"');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid JSON/i);
  });
});

describe('Endpoints CRUD, Validation & Cascade Delete', () => {
  test('POST /api/endpoints creates a monitor with defaults', async () => {
    const res = await request(app).post('/api/endpoints').send({
      name: 'Example API',
      url: 'https://example.com/health',
    });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Example API',
      url: 'https://example.com/health',
      method: 'GET',
      intervalSeconds: 60,
      timeoutMs: 5000,
      expectedStatus: 200,
      isActive: true,
      currentStatus: 'pending',
      consecutiveFailures: 0,
    });
  });

  test('POST /api/endpoints rejects invalid URL and non-HTTP schemes with 400', async () => {
    const badRes = await request(app).post('/api/endpoints').send({
      name: 'Invalid URL',
      url: 'ftp://example.com/file',
    });

    expect(badRes.status).toBe(400);
    expect(badRes.body.error).toBe('Validation failed');
    expect(Array.isArray(badRes.body.details)).toBe(true);
    expect(badRes.body.details.some((d) => d.field === 'url')).toBe(true);
  });

  test('POST /api/endpoints returns 409 on duplicate URL', async () => {
    const payload = {
      name: 'Primary API',
      url: 'https://api.example.com/status',
    };

    const first = await request(app).post('/api/endpoints').send(payload);
    expect(first.status).toBe(201);

    const second = await request(app).post('/api/endpoints').send({
      ...payload,
      name: 'Duplicate API',
    });
    expect(second.status).toBe(409);
    expect(second.body.error).toMatch(/already exists/i);
  });

  test('GET /api/endpoints supports status and active filters and rejects bad filters', async () => {
    await Endpoint.create([
      {
        name: 'Up API',
        url: 'https://up.example.com',
        currentStatus: 'up',
        isActive: true,
      },
      {
        name: 'Paused Down API',
        url: 'https://down.example.com',
        currentStatus: 'down',
        isActive: false,
      },
    ]);

    const upRes = await request(app).get('/api/endpoints?status=up&active=true');
    expect(upRes.status).toBe(200);
    expect(upRes.body.count).toBe(1);
    expect(upRes.body.data[0].name).toBe('Up API');

    const badStatus = await request(app).get('/api/endpoints?status=weird');
    expect(badStatus.status).toBe(400);

    const badActive = await request(app).get('/api/endpoints?active=maybe');
    expect(badActive.status).toBe(400);
  });

  test('GET /api/endpoints/:id rejects malformed ObjectId (400) and missing ID (404)', async () => {
    const malformed = await request(app).get('/api/endpoints/12345');
    expect(malformed.status).toBe(400);

    const missingId = new mongoose.Types.ObjectId().toString();
    const missing = await request(app).get(`/api/endpoints/${missingId}`);
    expect(missing.status).toBe(404);
  });

  test('PATCH /api/endpoints/:id updates only provided fields and rejects empty body', async () => {
    const created = await Endpoint.create({
      name: 'Orders API',
      url: 'https://orders.example.com',
      intervalSeconds: 300,
      expectedStatus: 201,
    });

    const emptyPatch = await request(app)
      .patch(`/api/endpoints/${created._id}`)
      .send({});
    expect(emptyPatch.status).toBe(400);

    const patched = await request(app)
      .patch(`/api/endpoints/${created._id}`)
      .send({ name: 'Orders v2 API', isActive: false });

    expect(patched.status).toBe(200);
    expect(patched.body.data).toMatchObject({
      name: 'Orders v2 API',
      isActive: false,
      intervalSeconds: 300,
      expectedStatus: 201,
    });
  });

  test('DELETE /api/endpoints/:id cascades CheckLog, Incident, and AlertEvent removal', async () => {
    const ep = await Endpoint.create({
      name: 'Cascade Monitor',
      url: 'https://cascade.example.com',
      currentStatus: 'down',
    });

    await Promise.all([
      CheckLog.create({
        endpointId: ep._id,
        statusCode: 500,
        responseTimeMs: 220,
        isUp: false,
      }),
      Incident.create({
        endpointId: ep._id,
        failureReason: '3 consecutive failures: HTTP 500',
      }),
      AlertEvent.create({
        endpointId: ep._id,
        endpointName: ep.name,
        endpointUrl: ep.url,
        eventType: 'down',
        severity: 'critical',
        previousStatus: 'degraded',
        nextStatus: 'down',
        title: 'Endpoint is down',
        message: 'Simulated outage',
      }),
    ]);

    const delRes = await request(app).delete(`/api/endpoints/${ep._id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deletedId).toBe(String(ep._id));

    const [epLeft, logsLeft, incidentsLeft, alertsLeft] = await Promise.all([
      Endpoint.countDocuments({ _id: ep._id }),
      CheckLog.countDocuments({ endpointId: ep._id }),
      Incident.countDocuments({ endpointId: ep._id }),
      AlertEvent.countDocuments({ endpointId: ep._id }),
    ]);

    expect(epLeft).toBe(0);
    expect(logsLeft).toBe(0);
    expect(incidentsLeft).toBe(0);
    expect(alertsLeft).toBe(0);
  });
});

describe('Metrics Aggregations & Dashboard Summary', () => {
  test('GET /api/endpoints/summary and /:id/metrics aggregate uptime & latency accurately', async () => {
    const now = Date.now();
    const ep1 = await Endpoint.create({
      name: 'Auth API',
      url: 'https://auth.example.com',
      currentStatus: 'up',
      isActive: true,
    });
    const ep2 = await Endpoint.create({
      name: 'Billing API',
      url: 'https://billing.example.com',
      currentStatus: 'down',
      isActive: false,
    });

    await CheckLog.insertMany([
      {
        endpointId: ep1._id,
        statusCode: 200,
        responseTimeMs: 100,
        isUp: true,
        checkedAt: new Date(now - 30 * 60 * 1000),
      },
      {
        endpointId: ep1._id,
        statusCode: 200,
        responseTimeMs: 200,
        isUp: true,
        checkedAt: new Date(now - 20 * 60 * 1000),
      },
      {
        endpointId: ep1._id,
        statusCode: 500,
        responseTimeMs: 300,
        isUp: false,
        errorMessage: 'Expected HTTP 200 but received 500',
        checkedAt: new Date(now - 10 * 60 * 1000),
      },
      {
        endpointId: ep1._id,
        statusCode: 200,
        responseTimeMs: 9999,
        isUp: true,
        checkedAt: new Date(now - 48 * 60 * 60 * 1000),
      },
    ]);

    await Incident.create({
      endpointId: ep2._id,
      status: 'open',
      failureReason: 'Timeout',
    });

    const summaryRes = await request(app).get('/api/endpoints/summary?hours=24');
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data).toMatchObject({
      windowHours: 24,
      totalEndpoints: 2,
      up: 1,
      paused: 1,
      down: 0,
      openIncidents: 1,
      overallUptimePercent: 66.67,
      avgLatencyMs: 200,
    });

    const metricsRes = await request(app).get(
      `/api/endpoints/${ep1._id}/metrics?hours=24`
    );
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.body.data.summary).toEqual({
      totalChecks: 3,
      upChecks: 2,
      downChecks: 1,
      uptimePercent: 66.67,
      avgLatencyMs: 200,
      minLatencyMs: 100,
      maxLatencyMs: 300,
    });
    expect(metricsRes.body.data.timeline.map((l) => l.responseTimeMs)).toEqual([
      100, 200, 300,
    ]);

    const badHours = await request(app).get('/api/endpoints/summary?hours=0');
    expect(badHours.status).toBe(400);
  });
});

describe('Incidents State Machine & Alert Read Controls', () => {
  test('PATCH /api/incidents/:id enforces valid transitions and saves notes', async () => {
    const ep = await Endpoint.create({
      name: 'Search API',
      url: 'https://search.example.com',
      currentStatus: 'down',
    });
    const incident = await Incident.create({
      endpointId: ep._id,
      status: 'open',
      failureReason: 'HTTP 503',
    });

    const investigating = await request(app)
      .patch(`/api/incidents/${incident._id}`)
      .send({ status: 'investigating', rootCauseNotes: 'Checking DB pool' });
    expect(investigating.status).toBe(200);
    expect(investigating.body.data.status).toBe('investigating');
    expect(investigating.body.data.rootCauseNotes).toBe('Checking DB pool');

    const resolved = await request(app)
      .patch(`/api/incidents/${incident._id}`)
      .send({ status: 'resolved' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.status).toBe('resolved');
    expect(resolved.body.data.resolvedAt).toBeTruthy();

    const reopen = await request(app)
      .patch(`/api/incidents/${incident._id}`)
      .send({ status: 'open' });
    expect(reopen.status).toBe(409);

    const postMortem = await request(app)
      .patch(`/api/incidents/${incident._id}`)
      .send({ rootCauseNotes: 'Post-mortem: raised connection limit.' });
    expect(postMortem.status).toBe(200);
    expect(postMortem.body.data.rootCauseNotes).toBe(
      'Post-mortem: raised connection limit.'
    );
  });

  test('Alert endpoints list unread counts and support mark-read / read-all', async () => {
    const ep = await Endpoint.create({
      name: 'Gateway',
      url: 'https://gateway.example.com',
    });

    const [a1, a2] = await AlertEvent.insertMany([
      {
        endpointId: ep._id,
        endpointName: ep.name,
        endpointUrl: ep.url,
        eventType: 'down',
        severity: 'critical',
        previousStatus: 'degraded',
        nextStatus: 'down',
        title: 'Endpoint is down',
        message: 'Failure 1',
      },
      {
        endpointId: ep._id,
        endpointName: ep.name,
        endpointUrl: ep.url,
        eventType: 'recovered',
        severity: 'recovery',
        previousStatus: 'down',
        nextStatus: 'up',
        title: 'Recovered — back operational',
        message: 'Back online',
      },
    ]);

    const listRes = await request(app).get('/api/alerts?unreadOnly=true');
    expect(listRes.status).toBe(200);
    expect(listRes.body.count).toBe(2);
    expect(listRes.body.unreadCount).toBe(2);

    const badLimit = await request(app).get('/api/alerts?limit=0');
    expect(badLimit.status).toBe(400);

    const readOne = await request(app).patch(`/api/alerts/${a1._id}/read`);
    expect(readOne.status).toBe(200);
    expect(readOne.body.data.isRead).toBe(true);
    expect(readOne.body.unreadCount).toBe(1);

    const unreadFiltered = await request(app).get('/api/alerts?unreadOnly=true');
    expect(unreadFiltered.body.count).toBe(1);
    expect(unreadFiltered.body.data[0]._id).toBe(String(a2._id));

    const readAll = await request(app).patch('/api/alerts/read-all');
    expect(readAll.status).toBe(200);
    expect(readAll.body.updatedCount).toBe(1);
    expect(readAll.body.unreadCount).toBe(0);
  });
});
