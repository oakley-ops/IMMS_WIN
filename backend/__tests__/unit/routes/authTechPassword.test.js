process.env.JWT_SECRET = 'test';

jest.mock('../../../db', () => ({ executeWithRetry: jest.fn(), pool: { query: jest.fn() } }));
jest.mock('../../../src/services/badgeAuth/badgeAuthService', () => ({
  ...jest.requireActual('../../../src/services/badgeAuth/badgeAuthService'),
  checkBadgeStillValid: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { executeWithRetry } = require('../../../db');
const svc = require('../../../src/services/badgeAuth/badgeAuthService');

const app = express();
app.use(express.json());
app.use('/api/v1/auth', require('../../../src/routes/auth'));

const HASH = bcrypt.hashSync('right-pw', 4);
// /login reads the user with the query that selects password_hash; login_attempts and last_login get no rows
const signInAs = (role) => executeWithRetry.mockImplementation(async (sql) =>
  (/password_hash/.test(sql) ? { rows: [{ user_id: 4, username: 'u', password_hash: HASH, role }] } : { rows: [] }));
const verifyAs = (role) => executeWithRetry.mockResolvedValue({ rows: [{ user_id: 4, username: 'u', role }] });
const passwordToken = (role) => jwt.sign({ id: 4, username: 'u', role }, 'test');
const login = (password) => request(app).post('/api/v1/auth/login').send({ username: 'u', password });
const verify = (token) => request(app).get('/api/v1/auth/verify').set('Authorization', `Bearer ${token}`);

describe('tech accounts and passwords while badge login is on', () => {
  let savedEnv;
  beforeEach(() => {
    savedEnv = { ...process.env };
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    process.env = savedEnv;
    jest.restoreAllMocks();
  });

  test('POST /login refuses a tech account with the right password while badge login is on', async () => {
    process.env.BADGE_LOGIN_ENABLED = 'true';
    signInAs('tech');
    const res = await login('right-pw');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ message: 'Techs sign in with their badge', code: 'badge_required' });
    expect(executeWithRetry.mock.calls.some(([sql]) => /last_login/.test(sql))).toBe(false);
  });

  test('POST /login answers a wrong tech password with the usual Invalid credentials', async () => {
    process.env.BADGE_LOGIN_ENABLED = 'true';
    signInAs('tech');
    const res = await login('wrong-pw');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: 'Invalid credentials' });
  });

  test('POST /login lets a tech account in with its password while badge login is off', async () => {
    delete process.env.BADGE_LOGIN_ENABLED;
    signInAs('tech');
    const res = await login('right-pw');
    expect(res.status).toBe(200);
    expect(jwt.verify(res.body.token, 'test')).toMatchObject({ id: 4, role: 'tech' });
  });

  test('POST /login lets an admin in with a password while badge login is on', async () => {
    process.env.BADGE_LOGIN_ENABLED = 'true';
    signInAs('admin');
    const res = await login('right-pw');
    expect(res.status).toBe(200);
    expect(jwt.verify(res.body.token, 'test')).toMatchObject({ role: 'admin' });
  });

  test('GET /verify signs out a tech password session while badge login is on', async () => {
    process.env.BADGE_LOGIN_ENABLED = 'true';
    verifyAs('tech');
    const res = await verify(passwordToken('tech'));
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: 'Techs sign in with their badge' });
  });

  test('GET /verify keeps a tech password session while badge login is off', async () => {
    delete process.env.BADGE_LOGIN_ENABLED;
    verifyAs('tech');
    const res = await verify(passwordToken('tech'));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ user_id: 4, role: 'tech' });
  });

  test('GET /verify keeps an admin password session while badge login is on', async () => {
    process.env.BADGE_LOGIN_ENABLED = 'true';
    verifyAs('admin');
    const res = await verify(passwordToken('admin'));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: 'admin' });
  });

  test('GET /verify keeps a live badge session while badge login is on', async () => {
    process.env.BADGE_LOGIN_ENABLED = 'true';
    svc.checkBadgeStillValid.mockResolvedValue(true);
    verifyAs('tech');
    const token = svc.signBadgeToken(
      { user: { id: 4, username: 'tech', role: 'tech' }, technician: { technician_id: 7, name: 'J. Smith' }, badge_id: 'B-1' },
      { secret: 'test', ttl: '1h' }
    );
    const res = await verify(token);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ auth: 'badge', technician_id: 7 });
  });
});
