process.env.JWT_SECRET = 'test';

jest.mock('../../../db', () => ({ executeWithRetry: jest.fn(), pool: { query: jest.fn() } }));
jest.mock('../../../src/services/badgeAuth/badgeAuthService', () => ({
  ...jest.requireActual('../../../src/services/badgeAuth/badgeAuthService'),
  resolveBadgeLogin: jest.fn(),
  checkBadgeStillValid: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { executeWithRetry } = require('../../../db');
const svc = require('../../../src/services/badgeAuth/badgeAuthService');

const app = express();
app.use(express.json());
app.use('/api/v1/auth', require('../../../src/routes/auth'));

const identity = {
  user: { id: 9, username: 'tech', role: 'tech' },
  technician: { technician_id: 7, name: 'J. Smith' },
  badge_id: 'B-1',
};
const badgeToken = () =>
  svc.signBadgeToken(identity, { secret: 'test', ttl: '1h' });

describe('badge auth routes', () => {
  let savedEnv;
  beforeEach(() => {
    savedEnv = { ...process.env };
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    process.env = savedEnv;
    jest.restoreAllMocks();
  });

  test('GET /badge-config reports the env switch and idle minutes', async () => {
    process.env.BADGE_LOGIN_ENABLED = 'true';
    process.env.BADGE_IDLE_MINUTES = '5';
    const res = await request(app).get('/api/v1/auth/badge-config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ enabled: true, idleMinutes: 5 });
  });

  test('POST /badge-login issues a tech token that carries the technician', async () => {
    svc.resolveBadgeLogin.mockResolvedValue(identity);
    const res = await request(app).post('/api/v1/auth/badge-login').send({ badge_id: ' B-1 ' });
    expect(res.status).toBe(200);
    expect(svc.resolveBadgeLogin.mock.calls[0][1]).toBe('B-1');
    expect(jwt.verify(res.body.token, 'test')).toMatchObject({
      role: 'tech', auth: 'badge', technician_id: 7, badge_id: 'B-1',
    });
    expect(res.body.user).toEqual({
      id: 9, username: 'tech', role: 'tech', technician_id: 7,
      technician_name: 'J. Smith', badge_id: 'B-1', auth: 'badge',
    });
  });

  test('POST /badge-login answers a refused badge with 403, never 401', async () => {
    svc.resolveBadgeLogin.mockRejectedValue(new svc.BadgeAuthError(403, 'unknown_badge', 'Badge not registered'));
    const res = await request(app).post('/api/v1/auth/badge-login').send({ badge_id: 'X' });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ message: 'Badge not registered', code: 'unknown_badge' });
  });

  test('POST /badge-login turns unexpected errors into 500', async () => {
    svc.resolveBadgeLogin.mockRejectedValue(new Error('boom'));
    const res = await request(app).post('/api/v1/auth/badge-login').send({ badge_id: 'X' });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ message: 'Badge login failed' });
  });

  test('POST /badge-login rejects a missing badge_id with 400', async () => {
    const res = await request(app).post('/api/v1/auth/badge-login').send({});
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: 'badge_id is required' });
  });

  test('six swipes in a row are not rate-limited like passwords', async () => {
    svc.resolveBadgeLogin.mockResolvedValue(identity);
    for (let i = 0; i < 6; i++) {
      const res = await request(app).post('/api/v1/auth/badge-login').send({ badge_id: 'B-1' });
      expect(res.status).not.toBe(429);
    }
  });

  test('GET /verify returns technician fields for a live badge token', async () => {
    svc.checkBadgeStillValid.mockResolvedValue(true);
    executeWithRetry.mockResolvedValue({ rows: [{ user_id: 9, username: 'tech', role: 'tech' }] });
    const res = await request(app).get('/api/v1/auth/verify').set('Authorization', `Bearer ${badgeToken()}`);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      auth: 'badge', technician_id: 7, technician_name: 'J. Smith', id: 9, badge_id: 'B-1', user_id: 9,
    });
  });

  test('GET /verify returns 401 once the badge is turned off', async () => {
    svc.checkBadgeStillValid.mockResolvedValue(false);
    const res = await request(app).get('/api/v1/auth/verify').set('Authorization', `Bearer ${badgeToken()}`);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: 'Badge turned off' });
  });

  test('GET /verify refuses a badge token once the shared account is no longer tech', async () => {
    svc.checkBadgeStillValid.mockResolvedValue(true);
    executeWithRetry.mockResolvedValue({ rows: [{ user_id: 9, username: 'tech', role: 'admin' }] });
    const res = await request(app).get('/api/v1/auth/verify').set('Authorization', `Bearer ${badgeToken()}`);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: svc.BADGE_MESSAGES.misconfigured });
  });

  test('GET /verify leaves password tokens unchanged', async () => {
    const token = jwt.sign({ id: 3, username: 'bob', role: 'admin' }, 'test');
    executeWithRetry.mockResolvedValue({ rows: [{ user_id: 3, username: 'bob', role: 'admin' }] });
    const res = await request(app).get('/api/v1/auth/verify').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(svc.checkBadgeStillValid).not.toHaveBeenCalled();
    expect(res.body.user.auth).toBeUndefined();
    expect(res.body.user).toEqual({ user_id: 3, username: 'bob', role: 'admin' });
  });
});
