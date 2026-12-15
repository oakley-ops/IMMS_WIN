const jwt = require('jsonwebtoken');

class BadgeAuthError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'BadgeAuthError';
    this.status = status;
    this.code = code;
  }
}

const BADGE_MESSAGES = {
  unknown_badge: 'Badge not registered',
  not_for_parts: "This badge isn't set up for parts — see an admin",
  badge_off: 'Badge turned off',
  disabled: 'Badge login is turned off',
  misconfigured: 'Badge login is misconfigured — see an admin',
  badge_required: 'Techs sign in with their badge',
};

function fail(status, code) {
  return new BadgeAuthError(status, code, BADGE_MESSAGES[code]);
}

// Read per call (no caching) so route handlers always see the current env.
function getBadgeConfig(env = process.env) {
  const idle = Number(env.BADGE_IDLE_MINUTES);
  return {
    enabled: env.BADGE_LOGIN_ENABLED === 'true',
    idleMinutes: Number.isFinite(idle) && idle >= 1 ? idle : 3,
    sharedUsername: env.BADGE_LOGIN_USERNAME || 'tech',
    tokenTtl: env.BADGE_TOKEN_TTL || '12h',
  };
}

function normalizeBadgeId(raw) {
  if (typeof raw !== 'string') return null;
  const id = raw.trim();
  return id.length >= 1 && id.length <= 100 ? id : null;
}

async function resolveBadgeLogin(db, badgeId, config) {
  if (!config.enabled) throw fail(503, 'disabled');

  const { rows: users } = await db.query(
    'SELECT user_id, username, role, is_active FROM users WHERE username = $1',
    [config.sharedUsername]
  );
  const user = users[0];
  if (!user || !user.is_active || user.role !== 'tech') throw fail(500, 'misconfigured');

  const { rows: badges } = await db.query(
    `SELECT br.badge_id, br.role, br.active, br.technician_id,
            t.name AS technician_name, t.active AS technician_active
       FROM badge_registrations br
       LEFT JOIN technicians t ON t.technician_id = br.technician_id
      WHERE br.badge_id = $1`,
    [badgeId]
  );
  const badge = badges[0];
  if (!badge) throw fail(403, 'unknown_badge');
  if (badge.role !== 'technician' || badge.technician_id == null) throw fail(403, 'not_for_parts');
  if (!badge.active || !badge.technician_active) throw fail(403, 'badge_off');

  return {
    user: { id: user.user_id, username: user.username, role: 'tech' },
    technician: { technician_id: badge.technician_id, name: badge.technician_name },
    badge_id: badge.badge_id,
  };
}

function signBadgeToken(identity, { secret, ttl }) {
  return jwt.sign(
    {
      id: identity.user.id,
      username: identity.user.username,
      role: 'tech',
      technician_id: identity.technician.technician_id,
      technician_name: identity.technician.name,
      badge_id: identity.badge_id,
      auth: 'badge',
    },
    secret,
    { expiresIn: ttl }
  );
}

function isBadgeClaims(claims) {
  return !!claims && claims.auth === 'badge' && !!claims.badge_id && claims.technician_id != null;
}

async function checkBadgeStillValid(db, { badge_id, technician_id }) {
  const { rows } = await db.query(
    `SELECT 1
       FROM badge_registrations br
       JOIN technicians t ON t.technician_id = br.technician_id
      WHERE br.badge_id = $1 AND br.technician_id = $2 AND br.active AND t.active`,
    [badge_id, technician_id]
  );
  return rows.length > 0;
}

module.exports = {
  BadgeAuthError,
  BADGE_MESSAGES,
  getBadgeConfig,
  normalizeBadgeId,
  resolveBadgeLogin,
  signBadgeToken,
  isBadgeClaims,
  checkBadgeStillValid,
};
