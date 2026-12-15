const jwt = require('jsonwebtoken');
const { isBadgeClaims, checkBadgeStillValid } = require('./badgeAuthService');

class CheckoutActorError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'CheckoutActorError';
    this.status = status;
  }
}

const ANONYMOUS = { userId: null, technicianId: null, badgeId: null };

// Turns an Authorization header into who is checking out parts.
// Missing header = anonymous (MCS path). Any present-but-bad header is 401.
async function resolveCheckoutActor(
  db,
  authorizationHeader,
  { secret, requireBadgeForTech, badgeRequiredMessage = 'Swipe your badge to check out parts' },
) {
  if (!authorizationHeader) return { ...ANONYMOUS };

  const match = /^Bearer (\S+)$/.exec(authorizationHeader);
  if (!match) throw new CheckoutActorError(401, 'Invalid or expired session');

  let claims;
  try {
    claims = jwt.verify(match[1], secret);
  } catch (e) {
    throw new CheckoutActorError(401, 'Invalid or expired session');
  }

  if (isBadgeClaims(claims)) {
    const valid = await checkBadgeStillValid(db, {
      badge_id: claims.badge_id,
      technician_id: claims.technician_id,
    });
    if (!valid) throw new CheckoutActorError(401, 'Badge turned off');
    return { userId: String(claims.id), technicianId: claims.technician_id, badgeId: claims.badge_id };
  }

  if (claims.role === 'tech' && requireBadgeForTech) {
    throw new CheckoutActorError(403, badgeRequiredMessage);
  }
  return { userId: String(claims.id), technicianId: null, badgeId: null };
}

module.exports = { CheckoutActorError, resolveCheckoutActor };
