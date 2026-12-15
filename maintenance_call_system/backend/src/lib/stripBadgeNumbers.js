// Badge numbers are credentials: one is enough to start an IMMS badge session as
// that tech. Call rows carry them (operator_badge_id, technician_badge_id) because
// the station swipe compares them on the server, but they never leave MCS in call
// data. Routes pass call payloads through this on the way out, and so does every
// socket event.

const BADGE_NUMBER_KEYS = new Set(['operator_badge_id', 'technician_badge_id', 'badge_id']);

// Only plain objects (pg rows, spread copies) are walked; Dates and the like pass as-is.
const isPlainObject = (value) => {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/** A copy of `value` without any badge-number key, at any depth. The input is not changed. */
const stripBadgeNumbers = (value) => {
  if (Array.isArray(value)) return value.map(stripBadgeNumbers);
  if (!isPlainObject(value)) return value;
  const copy = {};
  for (const [key, item] of Object.entries(value)) {
    if (!BADGE_NUMBER_KEYS.has(key)) copy[key] = stripBadgeNumbers(item);
  }
  return copy;
};

module.exports = { stripBadgeNumbers };
