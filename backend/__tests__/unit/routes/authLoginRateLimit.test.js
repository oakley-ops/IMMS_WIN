process.env.JWT_SECRET = 'test';

jest.mock('../../../db', () => ({ executeWithRetry: jest.fn(), pool: { query: jest.fn() } }));

const express = require('express');
const request = require('supertest');

// Own file so the limiter's in-memory count starts at zero.
const app = express();
app.set('trust proxy', true);
app.use(express.json());
app.use('/api/v1/auth', require('../../../src/routes/auth'));

describe('password login rate limit', () => {
  test('the sixth attempt gets 429 with a JSON message the login page can show', async () => {
    const attempt = () => request(app).post('/api/v1/auth/login').send({});
    for (let i = 1; i <= 5; i++) {
      const res = await attempt();
      expect(res.status).toBe(400);
    }
    const res = await attempt();
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ message: 'Too many login attempts, please try again later' });
  });
});
