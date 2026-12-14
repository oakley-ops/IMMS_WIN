const jwt = require('jsonwebtoken');
const svc = require('../../../src/services/badgeAuth/badgeAuthService');

const sharedUser = { user_id: 9, username: 'tech', role: 'tech', is_active: true };
const goodBadge = { badge_id: 'B-1', role: 'technician', active: true, technician_id: 7,
  technician_name: 'J. Smith', technician_active: true };
const on = { enabled: true, idleMinutes: 3, sharedUsername: 'tech', tokenTtl: '12h' };
function makeDb({ users = [sharedUser], badge = [goodBadge] } = {}) {
  return { query: jest.fn(async (sql) => (/FROM users/.test(sql) ? { rows: users }
    : /FROM badge_registrations/.test(sql) ? { rows: badge } : { rows: [] })) };
}

test('getBadgeConfig defaults to off, 3 minutes, tech, 12h', () => {
  expect(svc.getBadgeConfig({})).toEqual({ enabled: false, idleMinutes: 3, sharedUsername: 'tech', tokenTtl: '12h' });
});
test('getBadgeConfig reads env and rejects bad idle minutes', () => {
  expect(svc.getBadgeConfig({ BADGE_LOGIN_ENABLED: 'true', BADGE_IDLE_MINUTES: '5',
    BADGE_LOGIN_USERNAME: 'station', BADGE_TOKEN_TTL: '8h' }))
    .toEqual({ enabled: true, idleMinutes: 5, sharedUsername: 'station', tokenTtl: '8h' });
  expect(svc.getBadgeConfig({ BADGE_IDLE_MINUTES: 'abc' }).idleMinutes).toBe(3);
  expect(svc.getBadgeConfig({ BADGE_IDLE_MINUTES: '0' }).idleMinutes).toBe(3);
  expect(svc.getBadgeConfig({ BADGE_LOGIN_ENABLED: 'yes' }).enabled).toBe(false);
});
test('normalizeBadgeId trims and rejects junk', () => {
  expect(svc.normalizeBadgeId('  3F2A91C07B44\n')).toBe('3F2A91C07B44');
  expect(svc.normalizeBadgeId('')).toBeNull();
  expect(svc.normalizeBadgeId(123)).toBeNull();
  expect(svc.normalizeBadgeId('x'.repeat(101))).toBeNull();
});
test('resolveBadgeLogin returns the shared tech user and the technician', async () => {
  await expect(svc.resolveBadgeLogin(makeDb(), 'B-1', on)).resolves.toEqual({
    user: { id: 9, username: 'tech', role: 'tech' },
    technician: { technician_id: 7, name: 'J. Smith' },
    badge_id: 'B-1',
  });
});
test.each([
  ['badge login off', { cfg: { ...on, enabled: false } }, 503, 'disabled'],
  ['shared user missing', { users: [] }, 500, 'misconfigured'],
  ['shared user is not tech', { users: [{ ...sharedUser, role: 'admin' }] }, 500, 'misconfigured'],
  ['shared user inactive', { users: [{ ...sharedUser, is_active: false }] }, 500, 'misconfigured'],
  ['unknown badge', { badge: [] }, 403, 'unknown_badge'],
  ['operator badge', { badge: [{ ...goodBadge, role: 'operator', technician_id: null }] }, 403, 'not_for_parts'],
  ['unlinked technician badge', { badge: [{ ...goodBadge, technician_id: null }] }, 403, 'not_for_parts'],
  ['badge off', { badge: [{ ...goodBadge, active: false }] }, 403, 'badge_off'],
  ['technician inactive', { badge: [{ ...goodBadge, technician_active: false }] }, 403, 'badge_off'],
])('resolveBadgeLogin refuses: %s', async (_n, { cfg = on, ...db }, status, code) => {
  const err = await svc.resolveBadgeLogin(makeDb(db), 'B-1', cfg).catch((e) => e);
  expect(err).toBeInstanceOf(svc.BadgeAuthError);
  expect(err).toMatchObject({ status, code, message: svc.BADGE_MESSAGES[code] });
});
test('signBadgeToken carries the technician and isBadgeClaims recognizes it', () => {
  const identity = { user: { id: 9, username: 'tech', role: 'tech' },
    technician: { technician_id: 7, name: 'J. Smith' }, badge_id: 'B-1' };
  const claims = jwt.verify(svc.signBadgeToken(identity, { secret: 's', ttl: '12h' }), 's');
  expect(claims).toMatchObject({ id: 9, username: 'tech', role: 'tech', technician_id: 7,
    technician_name: 'J. Smith', badge_id: 'B-1', auth: 'badge' });
  expect(svc.isBadgeClaims(claims)).toBe(true);
  expect(svc.isBadgeClaims({ id: 1, role: 'tech' })).toBe(false);
});
test('checkBadgeStillValid checks badge, link and technician together', async () => {
  const db = { query: jest.fn().mockResolvedValueOnce({ rows: [{ ok: 1 }] }).mockResolvedValueOnce({ rows: [] }) };
  await expect(svc.checkBadgeStillValid(db, { badge_id: 'B-1', technician_id: 7 })).resolves.toBe(true);
  await expect(svc.checkBadgeStillValid(db, { badge_id: 'B-1', technician_id: 7 })).resolves.toBe(false);
  expect(db.query.mock.calls[0][1]).toEqual(['B-1', 7]);
});
