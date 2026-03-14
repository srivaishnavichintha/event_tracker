const request = require('supertest');
const express = require('express');

// --- Mocks ---
jest.mock('../src/services/rabbitmq', () => ({
  connectRabbitMQ: jest.fn().mockResolvedValue({}),
  publishMessage: jest.fn().mockResolvedValue(true),
  closeRabbitMQ: jest.fn().mockResolvedValue(undefined),
  getChannel: jest.fn().mockReturnValue({}),
}));

jest.mock('mongoose', () => {
  const actual = jest.requireActual('mongoose');
  return {
    ...actual,
    connect: jest.fn().mockResolvedValue({}),
    disconnect: jest.fn().mockResolvedValue({}),
    connection: { readyState: 1 },
  };
});

// Build a fresh app instance for tests
const { rateLimiter, clearStore } = require('../src/middlewares/rateLimiter');
const activityRoutes = require('../src/routes/activityRoutes');

const app = express();
app.use(express.json());
app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/v1', activityRoutes);

const { publishMessage } = require('../src/services/rabbitmq');

const VALID_BODY = {
  userId: 'a1b2c3d4-e5f6-7890-1234-567890abcdef',
  eventType: 'user_login',
  timestamp: '2023-10-27T10:00:00Z',
  payload: { ipAddress: '192.168.1.1', device: 'desktop', browser: 'Chrome' },
};

beforeEach(() => {
  clearStore();
  publishMessage.mockResolvedValue(true);
});

// ─── Health endpoint ─────────────────────────────────────────────────────────

describe('GET /health', () => {
  it('returns 200 with status ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

// ─── POST /api/v1/activities – happy path ────────────────────────────────────

describe('POST /api/v1/activities – valid payload', () => {
  it('returns 202 and an eventId', async () => {
    const res = await request(app).post('/api/v1/activities').send(VALID_BODY);
    expect(res.status).toBe(202);
    expect(res.body).toHaveProperty('eventId');
    expect(res.body.message).toMatch(/accepted/i);
  });

  it('calls publishMessage once with the event data', async () => {
    await request(app).post('/api/v1/activities').send(VALID_BODY);
    expect(publishMessage).toHaveBeenCalledTimes(1);
    const published = publishMessage.mock.calls[0][0];
    expect(published.userId).toBe(VALID_BODY.userId);
    expect(published.eventType).toBe(VALID_BODY.eventType);
    expect(published).toHaveProperty('id');
  });
});

// ─── POST /api/v1/activities – validation errors ─────────────────────────────

describe('POST /api/v1/activities – validation', () => {
  const cases = [
    ['missing userId', { ...VALID_BODY, userId: undefined }],
    ['empty userId', { ...VALID_BODY, userId: '' }],
    ['missing eventType', { ...VALID_BODY, eventType: undefined }],
    ['empty eventType', { ...VALID_BODY, eventType: '  ' }],
    ['missing timestamp', { ...VALID_BODY, timestamp: undefined }],
    ['invalid timestamp', { ...VALID_BODY, timestamp: 'not-a-date' }],
    ['missing payload', { ...VALID_BODY, payload: undefined }],
    ['payload as array', { ...VALID_BODY, payload: [1, 2, 3] }],
    ['payload as string', { ...VALID_BODY, payload: 'string' }],
  ];

  test.each(cases)('%s → 400', async (_label, body) => {
    const res = await request(app).post('/api/v1/activities').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Bad Request');
    expect(res.body.details.length).toBeGreaterThan(0);
  });

  it('does not call publishMessage on invalid input', async () => {
    await request(app).post('/api/v1/activities').send({ userId: '' });
    expect(publishMessage).not.toHaveBeenCalled();
  });
});

// ─── POST /api/v1/activities – RabbitMQ failure ──────────────────────────────

describe('POST /api/v1/activities – broker failure', () => {
  it('returns 503 when publishMessage throws', async () => {
    publishMessage.mockRejectedValueOnce(new Error('broker down'));
    const res = await request(app).post('/api/v1/activities').send(VALID_BODY);
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('Service Unavailable');
  });
});

// ─── Rate limiter ─────────────────────────────────────────────────────────────

describe('Rate limiting', () => {
  const OLD_ENV = process.env;

  beforeEach(() => {
    process.env = { ...OLD_ENV, RATE_LIMIT_MAX_REQUESTS: '3', RATE_LIMIT_WINDOW_MS: '60000' };
    clearStore();
  });

  afterEach(() => {
    process.env = OLD_ENV;
  });

  it('allows requests up to the limit', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await request(app).post('/api/v1/activities').send(VALID_BODY);
      expect(res.status).toBe(202);
    }
  });

  it('returns 429 with Retry-After once limit exceeded', async () => {
    for (let i = 0; i < 3; i++) {
      await request(app).post('/api/v1/activities').send(VALID_BODY);
    }
    const res = await request(app).post('/api/v1/activities').send(VALID_BODY);
    expect(res.status).toBe(429);
    expect(res.headers).toHaveProperty('retry-after');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(res.body.error).toBe('Too Many Requests');
  });
});
