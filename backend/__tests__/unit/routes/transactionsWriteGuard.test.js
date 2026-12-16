process.env.JWT_SECRET = 'test';

jest.mock('../../../db', () => ({ pool: { query: jest.fn() } }));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { pool } = require('../../../db');

const app = express();
app.use(express.json());
app.use('/api/v1/transactions', require('../../../src/routes/transactions'));

const tokenFor = (role, extra = {}) => jwt.sign({ id: 4, username: 'u', role, ...extra }, 'test');
const usage = { part_id: 3, machine_id: null, quantity: 1, transaction_type: 'usage' };

describe('transactions write guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('POST /transactions refuses a request with no sign-in and changes nothing', async () => {
    const res = await request(app).post('/api/v1/transactions').send(usage);
    expect(res.status).toBe(401);
    expect(pool.query).not.toHaveBeenCalled();
  });
  test('POST /transactions refuses a tech and changes nothing', async () => {
    const res = await request(app).post('/api/v1/transactions').set('Authorization', `Bearer ${tokenFor('tech')}`).send(usage);
    expect(res.status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });
  test('POST /transactions lets an admin record a transaction', async () => {
    pool.query.mockImplementation(async (sql) => (/UPDATE parts/.test(sql) ? { rows: [{ quantity: 5 }] }
      : /INSERT INTO transactions/.test(sql) ? { rows: [{ transaction_id: 1 }] } : { rows: [] }));
    const res = await request(app).post('/api/v1/transactions').set('Authorization', `Bearer ${tokenFor('admin')}`).send(usage);
    expect(res.status).toBe(201);
  });
});
