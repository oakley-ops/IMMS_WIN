process.env.JWT_SECRET = 'test';

jest.mock('../../../db', () => ({ executeWithRetry: jest.fn(), pool: { query: jest.fn() } }));
jest.mock('../../../src/services/badgeAuth/badgeAuthService', () => ({
  ...jest.requireActual('../../../src/services/badgeAuth/badgeAuthService'),
  resolveBadgeLogin: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const svc = require('../../../src/services/badgeAuth/badgeAuthService');

// This test has its own file so the limiter's in-memory count starts at zero.
// The app trusts proxies exactly like backend/index.js, so req.ip follows X-Forwarded-For.
const app = express();
app.set('trust proxy', true);
app.use(express.json());
app.use('/api/v1/auth', require('../../../src/routes/auth'));

const swipe = (forwardedFor, badgeId) =>
  request(app).post('/api/v1/auth/badge-login').set('X-Forwarded-For', forwardedFor).send({ badge_id: badgeId });

describe('badge-login rate limit', () => {
  test('a forged X-Forwarded-For does not start a fresh count: the 31st swipe in a minute gets 429', async () => {
    svc.resolveBadgeLogin.mockRejectedValue(new svc.BadgeAuthError(403, 'unknown_badge', 'Badge not registered'));
    // Pass-through spies: anything express-rate-limit reports still prints, and is checked below
    const errorSpy = jest.spyOn(console, 'error');
    const warnSpy = jest.spyOn(console, 'warn');
    try {
      for (let i = 1; i <= 30; i++) {
        const res = await swipe(`203.0.113.${i}`, `GUESS-${i}`);
        expect(res.status).toBe(403);
      }
      const res = await swipe('198.51.100.7', 'GUESS-31');
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ message: 'Too many badge swipes — wait a minute and try again' });

      // express-rate-limit reports a misconfiguration as an ERR_ERL_* error on the console
      const rateLimitWarnings = [...errorSpy.mock.calls, ...warnSpy.mock.calls]
        .flat()
        .filter((arg) => /ERR_ERL_/.test(String(arg)));
      expect(rateLimitWarnings).toEqual([]);
    } finally {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
