import http from 'node:http';
import {
  describe,
  test,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import Endpoint from '../src/models/Endpoint.js';
import Incident from '../src/models/Incident.js';
import AlertEvent from '../src/models/AlertEvent.js';
import {
  connectTestDB,
  clearTestDB,
  disconnectTestDB,
} from './setup/testDb.js';

let targetServer = null;
let targetBaseUrl = '';
let mockBehavior = { status: 200, delayMs: 0 };
let onRequestHook = null;

let savedWebhookUrl;
let savedNtfyUrl;

beforeAll(async () => {
  await connectTestDB();
targetServer = http.createServer((req, res) => {
    const behavior = { ...mockBehavior };
    if (onRequestHook) {
      const hook = onRequestHook;
      onRequestHook = null;
      hook();
    }

    const sendResponse = () => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(behavior.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: behavior.status < 400 }));
    };

    if (behavior.delayMs > 0) {
      const timer = setTimeout(sendResponse, behavior.delayMs);
      res.on('close', () => clearTimeout(timer));
    } else {
      sendResponse();
    }
  });

  await new Promise((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
  const { port } = targetServer.address();
  targetBaseUrl = `http://127.0.0.1:${port}`;
});

beforeEach(async () => {
  await clearTestDB();
  mockBehavior = { status: 200, delayMs: 0 };
  onRequestHook = null;
savedWebhookUrl = process.env.ALERT_WEBHOOK_URL;
  savedNtfyUrl = process.env.NTFY_TOPIC_URL;
  delete process.env.ALERT_WEBHOOK_URL;
  delete process.env.NTFY_TOPIC_URL;
});

afterEach(() => {
  if (savedWebhookUrl === undefined) delete process.env.ALERT_WEBHOOK_URL;
  else process.env.ALERT_WEBHOOK_URL = savedWebhookUrl;

  if (savedNtfyUrl === undefined) delete process.env.NTFY_TOPIC_URL;
  else process.env.NTFY_TOPIC_URL = savedNtfyUrl;
});

afterAll(async () => {
  if (targetServer) {
    targetServer.closeAllConnections?.();
    await new Promise((resolve) => targetServer.close(resolve));
  }
  await disconnectTestDB();
});

describe('Monitoring Engine, Incident Rules & Alert Suppression', () => {
  test('Suppresses pending baseline, opens incident on failure #3, avoids duplicates, and auto-resolves on fast recovery', async () => {
    const ep = await Endpoint.create({
      name: 'Local Test API',
      url: `${targetBaseUrl}/health`,
      expectedStatus: 200,
      timeoutMs: 3000,
    });
mockBehavior = { status: 500, delayMs: 0 };

    const c1 = await request(app).post(`/api/endpoints/${ep._id}/check`);
    expect(c1.status).toBe(200);
    expect(c1.body.data.endpoint.currentStatus).toBe('degraded');
    expect(c1.body.data.endpoint.consecutiveFailures).toBe(1);
    expect(await Incident.countDocuments({ endpointId: ep._id })).toBe(0);
    expect(await AlertEvent.countDocuments({ endpointId: ep._id })).toBe(0);

    const c2 = await request(app).post(`/api/endpoints/${ep._id}/check`);
    expect(c2.body.data.endpoint.currentStatus).toBe('degraded');
    expect(c2.body.data.endpoint.consecutiveFailures).toBe(2);
    expect(await Incident.countDocuments({ endpointId: ep._id })).toBe(0);
    expect(await AlertEvent.countDocuments({ endpointId: ep._id })).toBe(0);

    const c3 = await request(app).post(`/api/endpoints/${ep._id}/check`);
    expect(c3.body.data.endpoint.currentStatus).toBe('down');
    expect(c3.body.data.endpoint.consecutiveFailures).toBe(3);
    expect(await Incident.countDocuments({ endpointId: ep._id, status: 'open' })).toBe(1);

    const downAlerts = await AlertEvent.find({ endpointId: ep._id }).lean();
    expect(downAlerts).toHaveLength(1);
    expect(downAlerts[0].eventType).toBe('down');
    expect(downAlerts[0].severity).toBe('critical');

    await request(app).post(`/api/endpoints/${ep._id}/check`);
    expect(await Incident.countDocuments({ endpointId: ep._id })).toBe(1);
    expect(await AlertEvent.countDocuments({ endpointId: ep._id })).toBe(1);

    mockBehavior = { status: 200, delayMs: 0 };
    const recovery = await request(app).post(`/api/endpoints/${ep._id}/check`);
    expect(recovery.body.data.endpoint.currentStatus).toBe('up');
    expect(recovery.body.data.endpoint.consecutiveFailures).toBe(0);
const incident = await Incident.findOne({ endpointId: ep._id }).lean();
    expect(incident.status).toBe('resolved');
    expect(incident.resolvedAt).toBeTruthy();

    const latestAlert = await AlertEvent.findOne({ endpointId: ep._id })
      .sort({ createdAt: -1 })
      .lean();
    expect(latestAlert.eventType).toBe('recovered');
    expect(latestAlert.severity).toBe('recovery');
  });

  test('Slow recovery (>= 1500 ms) resolves incident and emits "Probe recovered; still degraded"', async () => {
    const ep = await Endpoint.create({
      name: 'Slow Recovery API',
      url: `${targetBaseUrl}/slow`,
      expectedStatus: 200,
      timeoutMs: 5000,
    });

    mockBehavior = { status: 503, delayMs: 0 };
    await request(app).post(`/api/endpoints/${ep._id}/check`);
    await request(app).post(`/api/endpoints/${ep._id}/check`);
    await request(app).post(`/api/endpoints/${ep._id}/check`);

    expect(await Incident.countDocuments({ endpointId: ep._id, status: 'open' })).toBe(1);

    mockBehavior = { status: 200, delayMs: 1650 };
    const res = await request(app).post(`/api/endpoints/${ep._id}/check`);

    expect(res.status).toBe(200);
    expect(res.body.data.endpoint.currentStatus).toBe('degraded');
    expect(res.body.data.endpoint.consecutiveFailures).toBe(0);
 const incident = await Incident.findOne({ endpointId: ep._id }).lean();
    expect(incident.status).toBe('resolved');

    const recoveryAlert = await AlertEvent.findOne({
      endpointId: ep._id,
      eventType: 'recovered_degraded',
    }).lean();
    expect(recoveryAlert).toBeTruthy();
    expect(recoveryAlert.severity).toBe('warning');
    expect(recoveryAlert.title).toBe('Probe recovered; still degraded');
  });

  test('Applies 10-minute flap cooldown to repeated up <-> degraded oscillations', async () => {
    const ep = await Endpoint.create({
      name: 'Flapping API',
      url: `${targetBaseUrl}/flap`,
      expectedStatus: 200,
      currentStatus: 'up',
    });

    mockBehavior = { status: 500, delayMs: 0 };
    await request(app).post(`/api/endpoints/${ep._id}/check`);

    mockBehavior = { status: 200, delayMs: 0 };
    await request(app).post(`/api/endpoints/${ep._id}/check`);

    mockBehavior = { status: 500, delayMs: 0 };
    await request(app).post(`/api/endpoints/${ep._id}/check`);

    const alerts = await AlertEvent.find({ endpointId: ep._id })
      .sort({ createdAt: 1 })
      .lean();
expect(alerts).toHaveLength(2);
    expect(alerts[0].eventType).toBe('degraded');
    expect(alerts[0].suppressedFlapCount).toBe(1);
    expect(alerts[1].eventType).toBe('up_from_degraded');
  });

  test('Aborts slow probes cleanly at timeoutMs via AbortController', async () => {
    const ep = await Endpoint.create({
      name: 'Timeout API',
      url: `${targetBaseUrl}/hang`,
      expectedStatus: 200,
      timeoutMs: 1000,
    });

    mockBehavior = { status: 200, delayMs: 2500 };
    const res = await request(app).post(`/api/endpoints/${ep._id}/check`);

    expect(res.status).toBe(200);
    expect(res.body.data.checkLog.isUp).toBe(false);
    expect(res.body.data.checkLog.statusCode).toBeNull();
    expect(res.body.data.checkLog.errorMessage).toMatch(
      /timed out after 1000ms/i
    );
  });

  test('Returns 409 when a duplicate manual check overlaps an in-flight probe', async () => {
    const ep = await Endpoint.create({
      name: 'Overlap API',
      url: `${targetBaseUrl}/overlap`,
      expectedStatus: 200,
      timeoutMs: 3000,
    });
let releaseArrived;
    const arrivedPromise = new Promise((resolve) => {
      releaseArrived = resolve;
    });
    onRequestHook = releaseArrived;
    mockBehavior = { status: 200, delayMs: 300 };

    const firstCheckPromise = request(app)
      .post(`/api/endpoints/${ep._id}/check`)
      .then((r) => r);

    await arrivedPromise;

    const overlappingRes = await request(app).post(
      `/api/endpoints/${ep._id}/check`
    );
    expect(overlappingRes.status).toBe(409);
    expect(overlappingRes.body.error).toMatch(/already in progress/i);

    const firstRes = await firstCheckPromise;
    expect(firstRes.status).toBe(200);
  });
});
