class BadgeAdminError extends Error {
  constructor(status, message, { code, holder } = {}) {
    super(message);
    this.name = 'BadgeAdminError';
    this.status = status;
    if (code !== undefined) this.code = code;
    if (holder !== undefined) this.holder = holder;
  }
}

const ROW_SELECT = `
  SELECT br.badge_id, br.person_name, br.role, br.technician_id,
         t.name AS technician_name, (br.active IS TRUE) AS active
  FROM badge_registrations br
  LEFT JOIN technicians t ON t.technician_id = br.technician_id`;

async function listActiveBadges(db) {
  const result = await db.query(`${ROW_SELECT} WHERE br.active ORDER BY br.person_name, br.badge_id`);
  return result.rows;
}

async function loadRow(client, badgeId) {
  const result = await client.query(`${ROW_SELECT} WHERE br.badge_id = $1`, [badgeId]);
  return result.rows[0];
}

async function inTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await work(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      // the original error is the one worth reporting
    }
    throw err;
  } finally {
    client.release();
  }
}

// Claim a badge number for a holder. Runs inside the caller's transaction.
// `holder` is { personName, role, technicianId, sameRow } where sameRow(row) says
// the existing active row already belongs to this holder.
async function claimNumber(client, badgeId, holder) {
  const { personName, role, technicianId = null, sameRow } = holder;
  const found = await client.query(
    'SELECT badge_id, person_name, role, technician_id, active FROM badge_registrations WHERE badge_id = $1 FOR UPDATE',
    [badgeId]
  );
  const row = found.rows[0];

  if (!row) {
    await client.query(
      'INSERT INTO badge_registrations (badge_id, person_name, role, technician_id, active) VALUES ($1, $2, $3, $4, true)',
      [badgeId, personName, role, technicianId]
    );
  } else if (row.active !== true) {
    await client.query(
      'UPDATE badge_registrations SET person_name = $2, role = $3, technician_id = $4, active = true, updated_at = NOW() WHERE badge_id = $1',
      [badgeId, personName, role, technicianId]
    );
  } else if (sameRow(row)) {
    await client.query(
      'UPDATE badge_registrations SET person_name = $2, updated_at = NOW() WHERE badge_id = $1',
      [badgeId, personName]
    );
  } else if (role === 'technician' && technicianId !== null && row.role === 'technician' && row.technician_id === null) {
    await client.query(
      'UPDATE badge_registrations SET technician_id = $2, person_name = $3, updated_at = NOW() WHERE badge_id = $1',
      [badgeId, technicianId, personName]
    );
  } else {
    throw new BadgeAdminError(409, `This badge is already assigned to ${row.person_name}`, {
      code: 'badge_in_use',
      holder: row.person_name,
    });
  }
}

async function setTechnicianBadge(pool, technicianId, badgeId) {
  return inTransaction(pool, async (client) => {
    const tech = await client.query(
      'SELECT technician_id, name, active FROM technicians WHERE technician_id = $1 FOR UPDATE',
      [technicianId]
    );
    const t = tech.rows[0];
    if (!t) throw new BadgeAdminError(404, 'Technician not found');
    if (t.active !== true) {
      throw new BadgeAdminError(409, 'Reactivate this technician before giving them a badge');
    }

    await claimNumber(client, badgeId, {
      personName: t.name,
      role: 'technician',
      technicianId: t.technician_id,
      sameRow: (row) => row.technician_id === t.technician_id,
    });
    await client.query(
      'UPDATE badge_registrations SET active = false, updated_at = NOW() WHERE technician_id = $1 AND badge_id <> $2 AND active',
      [t.technician_id, badgeId]
    );
    return loadRow(client, badgeId);
  });
}

async function removeTechnicianBadge(pool, technicianId) {
  const result = await pool.query(
    'UPDATE badge_registrations SET active = false, updated_at = NOW() WHERE technician_id = $1 AND active',
    [technicianId]
  );
  return { turnedOff: result.rowCount };
}

async function createOperatorBadge(pool, { badgeId, personName }) {
  return inTransaction(pool, async (client) => {
    await claimNumber(client, badgeId, {
      personName,
      role: 'operator',
      sameRow: () => false,
    });
    return loadRow(client, badgeId);
  });
}

async function updateOperatorBadge(pool, currentBadgeId, { badgeId, personName } = {}) {
  return inTransaction(pool, async (client) => {
    const current = await client.query(
      "SELECT badge_id, person_name FROM badge_registrations WHERE badge_id = $1 AND role = 'operator' AND active FOR UPDATE",
      [currentBadgeId]
    );
    const row = current.rows[0];
    if (!row) throw new BadgeAdminError(404, 'Operator badge not found');

    const name = personName !== undefined ? personName : row.person_name;
    if (badgeId !== undefined && badgeId !== currentBadgeId) {
      await claimNumber(client, badgeId, { personName: name, role: 'operator', sameRow: () => false });
      await client.query(
        'UPDATE badge_registrations SET active = false, updated_at = NOW() WHERE badge_id = $1',
        [currentBadgeId]
      );
      return loadRow(client, badgeId);
    }
    await client.query(
      'UPDATE badge_registrations SET person_name = $2, updated_at = NOW() WHERE badge_id = $1',
      [currentBadgeId, name]
    );
    return loadRow(client, currentBadgeId);
  });
}

async function removeOperatorBadge(pool, badgeId) {
  const result = await pool.query(
    "UPDATE badge_registrations SET active = false, updated_at = NOW() WHERE badge_id = $1 AND role = 'operator' AND active",
    [badgeId]
  );
  return { turnedOff: result.rowCount };
}

// Turns off a "Not linked" badge: role technician, no technician_id. A badge linked to a
// technician never matches (it is removed from that tech's row instead), so a miss reports
// zero, like the other removals.
async function removeUnlinkedTechnicianBadge(pool, badgeId) {
  const result = await pool.query(
    "UPDATE badge_registrations SET active = false, updated_at = NOW() WHERE badge_id = $1 AND role = 'technician' AND technician_id IS NULL AND active",
    [badgeId]
  );
  return { turnedOff: result.rowCount };
}

async function syncTechnicianBadges(client, { technicianId, name, active }) {
  await client.query(
    'UPDATE badge_registrations SET person_name = $2, active = (active AND $3), updated_at = NOW() WHERE technician_id = $1',
    [technicianId, name, active]
  );
}

module.exports = {
  BadgeAdminError,
  listActiveBadges,
  setTechnicianBadge,
  removeTechnicianBadge,
  createOperatorBadge,
  updateOperatorBadge,
  removeOperatorBadge,
  removeUnlinkedTechnicianBadge,
  syncTechnicianBadges,
};
