process.env.JWT_SECRET = 'test';

jest.mock('../../../db', () => ({
  executeWithRetry: jest.fn(),
  pool: { query: jest.fn(), connect: jest.fn() },
}));
jest.mock('../../../src/services/search/searchIndexer', () => ({
  indexPartById: jest.fn(() => Promise.resolve()),
  removePart: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../../src/services/search/searchService', () => ({ rankPartIds: jest.fn() }));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { executeWithRetry, pool } = require('../../../db');

const app = express();
app.use(express.json());
app.use('/api/v1/parts', require('../../../src/routes/parts'));

const tokenFor = (role, extra = {}) => jwt.sign({ id: 4, username: 'u', role, ...extra }, 'test');
const edit = { name: 'Seal', quantity: 999, minimum_quantity: 1 };
const updateCall = () => executeWithRetry.mock.calls.find(([sql]) => /UPDATE parts SET/.test(sql));

describe('parts write guards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    executeWithRetry.mockImplementation(async (sql) =>
      (/UPDATE parts SET/.test(sql) ? { rows: [{ part_id: 3, quantity: 10 }] } : { rows: [] }));
  });
  afterEach(() => jest.restoreAllMocks());

  describe('PUT /:id', () => {
    test.each([
      ['a tech password session', () => tokenFor('tech')],
      ['a badge session', () => tokenFor('tech', { auth: 'badge', technician_id: 7, badge_id: 'B-1' })],
    ])('%s editing a part keeps the stored quantity', async (_label, token) => {
      const res = await request(app).put('/api/v1/parts/3').set('Authorization', `Bearer ${token()}`).send(edit);
      expect(res.status).toBe(200);
      const [sql, params] = updateCall();
      expect(sql.replace(/\s+/g, ' ')).toContain('quantity = CASE WHEN $13 THEN quantity ELSE $4 END');
      expect(params[12]).toBe(true);
    });

    test.each([['admin'], ['purchasing']])('%s editing a part sets the quantity sent', async (role) => {
      const res = await request(app).put('/api/v1/parts/3').set('Authorization', `Bearer ${tokenFor(role)}`).send(edit);
      expect(res.status).toBe(200);
      const [, params] = updateCall();
      expect(params[3]).toBe(999);
      expect(params[12]).toBe(false);
    });
  });

  describe('POST /bulk (Import)', () => {
    test('refuses a request with no sign-in', async () => {
      const res = await request(app).post('/api/v1/parts/bulk').send([{ name: 'Seal', quantity: 0 }]);
      expect(res.status).toBe(401);
      expect(pool.connect).not.toHaveBeenCalled();
    });
    test('refuses a tech', async () => {
      const res = await request(app).post('/api/v1/parts/bulk')
        .set('Authorization', `Bearer ${tokenFor('tech')}`).send([{ name: 'Seal', quantity: 0 }]);
      expect(res.status).toBe(403);
      expect(pool.connect).not.toHaveBeenCalled();
    });
    test('lets an admin through to the import', async () => {
      const res = await request(app).post('/api/v1/parts/bulk').set('Authorization', `Bearer ${tokenFor('admin')}`).send({});
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Request body must be an array of parts' });
    });
  });
});
