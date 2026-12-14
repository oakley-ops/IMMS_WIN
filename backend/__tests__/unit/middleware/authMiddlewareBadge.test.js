process.env.JWT_SECRET = 'test';

jest.mock('../../../db', () => ({ pool: { query: jest.fn() } }));

const jwt = require('jsonwebtoken');
const { pool } = require('../../../db');
const authMiddleware = require('../../../src/middleware/authMiddleware');
const { BADGE_MESSAGES, signBadgeToken } = require('../../../src/services/badgeAuth/badgeAuthService');

const token = signBadgeToken(
  { user: { id: 9, username: 'tech' }, technician: { technician_id: 7, name: 'J. Smith' }, badge_id: 'B-1' },
  { secret: 'test', ttl: '1h' }
);

function run(role) {
  pool.query.mockResolvedValue({ rows: [{ user_id: 9, username: 'tech', role }] });
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  return authMiddleware(req, res, next).then(() => ({ req, res, next }));
}

describe('authMiddleware with badge tokens', () => {
  test('a badge token is refused once the shared account is no longer tech', async () => {
    const { res, next } = await run('admin');
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: BADGE_MESSAGES.misconfigured });
    expect(next).not.toHaveBeenCalled();
  });

  test('a badge token passes while the shared account is tech', async () => {
    const { req, next } = await run('tech');
    expect(next).toHaveBeenCalled();
    expect(req.user.role).toBe('tech');
  });
});
