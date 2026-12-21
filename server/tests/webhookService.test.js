import http from 'node:http';
import {
  describe,
  test,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  jest,
} from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import {
  getConfiguredWebhookChannels,
  sendAlertWebhooks,
} from '../src/services/webhookService.js';

const SECRET_TOPIC = 'pulsewatch-secret-topic-9x7z';
let webhookServer = null;
let serverBaseUrl = '';
let receivedRequests = [];
let mockWebhookBehavior = { status: 200, delayMs: 0 };

let savedWebhookUrl;
let savedNtfyUrl;
let savedTimeoutMs;
let errorSpy;
beforeAll(async () => {
  webhookServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const behavior = { ...mockWebhookBehavior };
      receivedRequests.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });

      const sendResponse = () => {
        if (res.writableEnded || res.destroyed) return;
        res.writeHead(behavior.status, { 'Content-Type': 'text/plain' });
        res.end(behavior.status < 300 ? 'ok' : 'fail');
      };

      if (behavior.delayMs > 0) {
        const timer = setTimeout(sendResponse, behavior.delayMs);
        res.on('close', () => clearTimeout(timer));
      } else {
        sendResponse();
      }
    });
  });

  await new Promise((resolve) => webhookServer.listen(0, '127.0.0.1', resolve));
  const { port } = webhookServer.address();
  serverBaseUrl = `http://127.0.0.1:${port}`;
});
beforeEach(() => {
  receivedRequests = [];
  mockWebhookBehavior = { status: 200, delayMs: 0 };

  savedWebhookUrl = process.env.ALERT_WEBHOOK_URL;
  savedNtfyUrl = process.env.NTFY_TOPIC_URL;
  savedTimeoutMs = process.env.WEBHOOK_TIMEOUT_MS;

  delete process.env.ALERT_WEBHOOK_URL;
  delete process.env.NTFY_TOPIC_URL;
  delete process.env.WEBHOOK_TIMEOUT_MS;

  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  errorSpy.mockRestore();

  if (savedWebhookUrl === undefined) delete process.env.ALERT_WEBHOOK_URL;
  else process.env.ALERT_WEBHOOK_URL = savedWebhookUrl;

  if (savedNtfyUrl === undefined) delete process.env.NTFY_TOPIC_URL;
  else process.env.NTFY_TOPIC_URL = savedNtfyUrl;

  if (savedTimeoutMs === undefined) delete process.env.WEBHOOK_TIMEOUT_MS;
  else process.env.WEBHOOK_TIMEOUT_MS = savedTimeoutMs;
});

afterAll(async () => {
  if (webhookServer) {
    webhookServer.closeAllConnections?.();
    await new Promise((resolve) => webhookServer.close(resolve));
  }
});
describe('Webhook Route & IPv4 Transport', () => {
  test('GET /api/alerts/test-webhook returns 405 with Allow: POST', async () => {
    const res = await request(app).get('/api/alerts/test-webhook');

    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('POST');
  });

  test('POST /api/alerts/test-webhook returns 400 when no channel is configured', async () => {
    const res = await request(app).post('/api/alerts/test-webhook');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/No webhook channel configured/i);
  });

  test('getConfiguredWebhookChannels returns safe channel names only', () => {
    process.env.NTFY_TOPIC_URL = `${serverBaseUrl}/${SECRET_TOPIC}`;
    process.env.ALERT_WEBHOOK_URL = `${serverBaseUrl}/custom-hook`;

    const channels = getConfiguredWebhookChannels();
    expect(channels).toEqual(['webhook', 'ntfy']);
    expect(JSON.stringify(channels)).not.toContain(SECRET_TOPIC);
  });

  test('POST /api/alerts/test-webhook delivers to ntfy and generic JSON webhook over IPv4', async () => {
    process.env.NTFY_TOPIC_URL = `${serverBaseUrl}/${SECRET_TOPIC}`;
    process.env.ALERT_WEBHOOK_URL = `${serverBaseUrl}/custom-hook`;

    const res = await request(app).post('/api/alerts/test-webhook');

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.channels).toEqual(['webhook', 'ntfy']);
    expect(receivedRequests).toHaveLength(2);
const ntfyReq = receivedRequests.find((r) => r.url === `/${SECRET_TOPIC}`);
    expect(ntfyReq).toBeTruthy();
    expect(ntfyReq.headers.priority).toBe('default');
    expect(ntfyReq.headers.tags).toBe('white_check_mark,green_circle');
    expect(ntfyReq.body).toContain('Transition: down -> up');

    const hookReq = receivedRequests.find((r) => r.url === '/custom-hook');
    expect(hookReq).toBeTruthy();
    const payload = JSON.parse(hookReq.body);
    expect(payload).toMatchObject({
      source: 'pulsewatch',
      endpointName: 'PulseWatch Test Monitor',
      severity: 'recovery',
      previousStatus: 'down',
      nextStatus: 'up',
    });
  });

  test('Sanitizes non-ASCII and CR/LF characters from ntfy Title header', async () => {
    process.env.NTFY_TOPIC_URL = `${serverBaseUrl}/${SECRET_TOPIC}`;

    const results = await sendAlertWebhooks({
      endpointName: 'Payments\r\nAPI',
      endpointUrl: 'https://payments.example.com',
      severity: 'critical',
      previousStatus: 'degraded',
      nextStatus: 'down',
      title: 'Outage — down → 503 🚨',
      message: '3 consecutive failures',
    });
expect(results[0]).toEqual({
      channel: 'ntfy',
      ok: true,
      statusCode: 200,
    });
    expect(receivedRequests[0].headers.priority).toBe('urgent');
    expect(receivedRequests[0].headers.title).toBe(
      'Payments API: Outage - down -> 503'
    );
  });

  test('Returns 502 on HTTP error without logging secret topic URLs', async () => {
    process.env.NTFY_TOPIC_URL = `${serverBaseUrl}/${SECRET_TOPIC}`;
    mockWebhookBehavior = { status: 500, delayMs: 0 };

    const res = await request(app).post('/api/alerts/test-webhook');

    expect(res.status).toBe(502);
    expect(res.body.ok).toBe(false);
    expect(res.body.results[0]).toMatchObject({
      channel: 'ntfy',
      ok: false,
      statusCode: 500,
      error: 'HTTP 500',
    });

    const loggedText = errorSpy.mock.calls.flat().join(' ');
    expect(loggedText).not.toContain(SECRET_TOPIC);
    expect(JSON.stringify(res.body)).not.toContain(SECRET_TOPIC);
  });
test('Enforces clamped WEBHOOK_TIMEOUT_MS deadline without leaking secrets', async () => {
    process.env.NTFY_TOPIC_URL = `${serverBaseUrl}/${SECRET_TOPIC}`;
    process.env.WEBHOOK_TIMEOUT_MS = '250';
    mockWebhookBehavior = { status: 200, delayMs: 2500 };

    const res = await request(app).post('/api/alerts/test-webhook');

    expect(res.status).toBe(502);
    expect(res.body.ok).toBe(false);
    expect(res.body.results[0]).toMatchObject({
      channel: 'ntfy',
      ok: false,
      statusCode: null,
      error: 'Timed out after 1000ms',
    });

    const loggedText = errorSpy.mock.calls.flat().join(' ');
    expect(loggedText).not.toContain(SECRET_TOPIC);
  });
});
