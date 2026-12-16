const svc = require('../../../src/services/badges/badgeAdminService');

// Fake pg client. `world` supplies: tech (row|undefined), badges (map badge_id -> row),
// current (operator row for the edit lock).
function makeDb(world = {}) {
  const calls = [];
  const client = {
    query: jest.fn(async (sql, params) => {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (/FROM technicians WHERE technician_id = \$1 FOR UPDATE/.test(sql)) {
        return { rows: world.tech ? [world.tech] : [] };
      }
      if (/FROM badge_registrations WHERE badge_id = \$1 .*FOR UPDATE/.test(sql)) {
        if (/role = 'operator' AND active/.test(sql)) {
          return { rows: world.current ? [world.current] : [] };
        }
        const row = (world.badges || {})[params[0]];
        return { rows: row ? [row] : [] };
      }
      if (/LEFT JOIN technicians/.test(sql) && /WHERE br.badge_id = \$1/.test(sql)) {
        return { rows: [{ badge_id: params[0], person_name: 'x', role: 'technician', technician_id: 7, technician_name: 'J. Smith', active: true }] };
      }
      return { rows: [], rowCount: world.rowCount ?? 1 };
    }),
    release: jest.fn(),
  };
  const pool = { connect: jest.fn(async () => client), query: client.query };
  return { pool, client, calls };
}

const sqls = (calls) => calls.map((c) => c.sql);
const find = (calls, re) => calls.find((c) => re.test(c.sql));
const activeTech = { technician_id: 7, name: 'J. Smith', active: true };

describe('setTechnicianBadge', () => {
  test('giving a tech a new number turns their old badge off in the same transaction', async () => {
    const { pool, calls } = makeDb({ tech: activeTech });
    await svc.setTechnicianBadge(pool, 7, 'NEW-1');
    const s = sqls(calls);
    const begin = s.indexOf('BEGIN');
    const claim = s.findIndex((q) => /^INSERT INTO badge_registrations/.test(q));
    const off = s.findIndex((q) => /SET active = false\b[\s\S]*badge_id <> \$2/.test(q));
    const commit = s.indexOf('COMMIT');
    expect(begin).toBeLessThan(claim);
    expect(claim).toBeLessThan(off);
    expect(off).toBeLessThan(commit);
    expect(calls[off].params).toEqual([7, 'NEW-1']);
  });

  test('a number that was turned off is reused for the new holder', async () => {
    const { pool, calls } = makeDb({
      tech: activeTech,
      badges: { 'OLD-9': { badge_id: 'OLD-9', person_name: 'Gone', role: 'operator', technician_id: null, active: false } },
    });
    await svc.setTechnicianBadge(pool, 7, 'OLD-9');
    expect(find(calls, /^INSERT INTO badge_registrations/)).toBeUndefined();
    const upd = find(calls, /SET person_name = \$2, role = \$3, technician_id = \$4, active = true/);
    expect(upd.params).toEqual(['OLD-9', 'J. Smith', 'technician', 7]);
  });

  test('a NULL active flag counts as off', async () => {
    const { pool, calls } = makeDb({
      tech: activeTech,
      badges: { 'N-1': { badge_id: 'N-1', person_name: 'Gone', role: 'operator', technician_id: null, active: null } },
    });
    await svc.setTechnicianBadge(pool, 7, 'N-1');
    expect(find(calls, /active = true/)).toBeDefined();
  });

  test('a number active on someone else is refused, naming the holder', async () => {
    const { pool, calls, client } = makeDb({
      tech: activeTech,
      badges: { 'B-2': { badge_id: 'B-2', person_name: 'R. Lopez', role: 'operator', technician_id: null, active: true } },
    });
    await expect(svc.setTechnicianBadge(pool, 7, 'B-2')).rejects.toMatchObject({
      status: 409,
      code: 'badge_in_use',
      holder: 'R. Lopez',
      message: 'This badge is already assigned to R. Lopez',
    });
    expect(sqls(calls)).toContain('ROLLBACK');
    expect(sqls(calls)).not.toContain('COMMIT');
    expect(client.release).toHaveBeenCalled();
  });

  test('another technician’s active badge is refused', async () => {
    const { pool } = makeDb({
      tech: activeTech,
      badges: { 'B-3': { badge_id: 'B-3', person_name: 'K. Wu', role: 'technician', technician_id: 8, active: true } },
    });
    await expect(svc.setTechnicianBadge(pool, 7, 'B-3')).rejects.toMatchObject({ status: 409, holder: 'K. Wu' });
  });

  test('scanning the tech’s current number again changes nothing', async () => {
    const { pool, calls } = makeDb({
      tech: activeTech,
      badges: { 'CUR-1': { badge_id: 'CUR-1', person_name: 'J. Smith', role: 'technician', technician_id: 7, active: true } },
    });
    const row = await svc.setTechnicianBadge(pool, 7, 'CUR-1');
    expect(find(calls, /^INSERT/)).toBeUndefined();
    expect(row.badge_id).toBe('CUR-1');
    expect(find(calls, /SET person_name = \$2, updated_at/).params).toEqual(['CUR-1', 'J. Smith']);
  });

  test('an unlinked technician badge can be linked to a tech', async () => {
    const { pool, calls } = makeDb({
      tech: activeTech,
      badges: { 'U-1': { badge_id: 'U-1', person_name: 'J Smith', role: 'technician', technician_id: null, active: true } },
    });
    await svc.setTechnicianBadge(pool, 7, 'U-1');
    expect(find(calls, /SET technician_id = \$2, person_name = \$3/).params).toEqual(['U-1', 7, 'J. Smith']);
    expect(find(calls, /^INSERT/)).toBeUndefined();
  });

  test('an inactive technician cannot be given a badge', async () => {
    const { pool, calls } = makeDb({ tech: { ...activeTech, active: false } });
    await expect(svc.setTechnicianBadge(pool, 7, 'X-1')).rejects.toMatchObject({
      status: 409,
      message: 'Reactivate this technician before giving them a badge',
    });
    expect(sqls(calls)).toContain('ROLLBACK');
  });

  test('a missing technician is a 404', async () => {
    const { pool } = makeDb({});
    await expect(svc.setTechnicianBadge(pool, 7, 'X-1')).rejects.toMatchObject({ status: 404, message: 'Technician not found' });
  });
});

describe('remove', () => {
  test('remove turns the badge off without deleting it', async () => {
    const { pool, calls } = makeDb({ rowCount: 1 });
    await expect(svc.removeTechnicianBadge(pool, 7)).resolves.toEqual({ turnedOff: 1 });
    expect(calls[0].sql).toMatch(/^UPDATE badge_registrations SET active = false/);
    expect(calls[0].params).toEqual([7]);
  });

  test('removing when nothing is active reports zero', async () => {
    const { pool } = makeDb({ rowCount: 0 });
    await expect(svc.removeTechnicianBadge(pool, 7)).resolves.toEqual({ turnedOff: 0 });
    await expect(svc.removeOperatorBadge(pool, 'Z')).resolves.toEqual({ turnedOff: 0 });
  });
});

describe('operator badges', () => {
  test('create inserts a new operator badge', async () => {
    const { pool, calls } = makeDb();
    await svc.createOperatorBadge(pool, { badgeId: 'OP-1', personName: 'R. Lopez' });
    expect(find(calls, /^INSERT/).params).toEqual(['OP-1', 'R. Lopez', 'operator', null]);
    expect(sqls(calls)).toContain('COMMIT');
  });

  test('reuse an off number', async () => {
    const { pool, calls } = makeDb({
      badges: { 'OP-2': { badge_id: 'OP-2', person_name: 'Old', role: 'technician', technician_id: 3, active: false } },
    });
    await svc.createOperatorBadge(pool, { badgeId: 'OP-2', personName: 'R. Lopez' });
    expect(find(calls, /^INSERT/)).toBeUndefined();
    expect(find(calls, /active = true/).params).toEqual(['OP-2', 'R. Lopez', 'operator', null]);
  });

  test('refuse an active one, even an unlinked technician badge', async () => {
    const { pool } = makeDb({
      badges: { 'OP-3': { badge_id: 'OP-3', person_name: 'T. Unlinked', role: 'technician', technician_id: null, active: true } },
    });
    await expect(svc.createOperatorBadge(pool, { badgeId: 'OP-3', personName: 'R. Lopez' })).rejects.toMatchObject({
      status: 409, code: 'badge_in_use', holder: 'T. Unlinked',
    });
  });

  test('change number claims the new one and turns the old one off', async () => {
    const { pool, calls } = makeDb({ current: { badge_id: 'OP-4', person_name: 'R. Lopez' } });
    await svc.updateOperatorBadge(pool, 'OP-4', { badgeId: 'OP-5' });
    expect(find(calls, /^INSERT/).params).toEqual(['OP-5', 'R. Lopez', 'operator', null]);
    expect(find(calls, /SET active = false, updated_at = NOW\(\) WHERE badge_id = \$1/).params).toEqual(['OP-4']);
  });

  test('rename updates the name only', async () => {
    const { pool, calls } = makeDb({ current: { badge_id: 'OP-4', person_name: 'R. Lopez' } });
    await svc.updateOperatorBadge(pool, 'OP-4', { personName: 'Rosa Lopez' });
    expect(find(calls, /^INSERT/)).toBeUndefined();
    expect(find(calls, /SET person_name = \$2, updated_at/).params).toEqual(['OP-4', 'Rosa Lopez']);
  });

  test('editing a missing or off operator badge is a 404', async () => {
    const { pool, calls } = makeDb({});
    await expect(svc.updateOperatorBadge(pool, 'NOPE', { personName: 'x' })).rejects.toMatchObject({
      status: 404, message: 'Operator badge not found',
    });
    expect(sqls(calls)).toContain('ROLLBACK');
  });

  test('remove turns an operator badge off', async () => {
    const { pool, calls } = makeDb({ rowCount: 1 });
    await expect(svc.removeOperatorBadge(pool, 'OP-4')).resolves.toEqual({ turnedOff: 1 });
    expect(calls[0].sql).toMatch(/role = 'operator' AND active/);
    // Unchanged by the "Not linked" removal: still operator rows only
    expect(calls[0].sql).toBe(
      "UPDATE badge_registrations SET active = false, updated_at = NOW() WHERE badge_id = $1 AND role = 'operator' AND active"
    );
    expect(calls[0].params).toEqual(['OP-4']);
  });
});

describe('"Not linked" technician badges', () => {
  const UNLINKED_ONLY = /WHERE badge_id = \$1 AND role = 'technician' AND technician_id IS NULL AND active$/;

  test('an unlinked technician badge is turned off, not deleted', async () => {
    const { pool, calls } = makeDb({ rowCount: 1 });
    await expect(svc.removeUnlinkedTechnicianBadge(pool, 'LOOSE-1')).resolves.toEqual({ turnedOff: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toMatch(/^UPDATE badge_registrations SET active = false, updated_at = NOW\(\) WHERE/);
    expect(calls[0].sql).toMatch(UNLINKED_ONLY);
    expect(calls[0].params).toEqual(['LOOSE-1']);
  });

  test('a badge linked to a technician is never touched: like the other removals, a miss reports zero', async () => {
    // The statement only matches technician badges with no technician_id, so for a
    // linked badge the database updates nothing and the removal reports { turnedOff: 0 }.
    const { pool, calls } = makeDb({ rowCount: 0 });
    await expect(svc.removeUnlinkedTechnicianBadge(pool, 'LINKED-1')).resolves.toEqual({ turnedOff: 0 });
    expect(calls[0].sql).toMatch(UNLINKED_ONLY);
  });
});

describe('syncTechnicianBadges', () => {
  test('syncTechnicianBadges carries the name and the active flag', async () => {
    const { client } = makeDb();
    await svc.syncTechnicianBadges(client, { technicianId: 7, name: 'J. Smith', active: false });
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0][1]).toEqual([7, 'J. Smith', false]);
    expect(client.query.mock.calls[0][0]).toMatch(/active = \(active AND \$3\)/);
  });
});

describe('listActiveBadges', () => {
  test('returns only active rows via the join', async () => {
    const db = { query: jest.fn(async () => ({ rows: [{ badge_id: 'A' }] })) };
    await expect(svc.listActiveBadges(db)).resolves.toEqual([{ badge_id: 'A' }]);
    expect(db.query.mock.calls[0][0]).toMatch(/LEFT JOIN technicians[\s\S]*WHERE br\.active/);
  });
});

test('never edits a badge number, deletes a badge row, or touches past transactions', async () => {
  const world = {
    tech: activeTech,
    current: { badge_id: 'OP-4', person_name: 'R. Lopez' },
    badges: { 'OLD-9': { badge_id: 'OLD-9', person_name: 'Gone', role: 'operator', technician_id: null, active: false } },
  };
  const { pool, client, calls } = makeDb(world);
  await svc.listActiveBadges(pool);
  await svc.setTechnicianBadge(pool, 7, 'NEW-1');
  await svc.setTechnicianBadge(pool, 7, 'OLD-9');
  await svc.removeTechnicianBadge(pool, 7);
  await svc.createOperatorBadge(pool, { badgeId: 'OP-1', personName: 'A' });
  await svc.updateOperatorBadge(pool, 'OP-4', { badgeId: 'OP-5', personName: 'B' });
  await svc.updateOperatorBadge(pool, 'OP-4', { personName: 'C' });
  await svc.removeOperatorBadge(pool, 'OP-4');
  await svc.removeUnlinkedTechnicianBadge(pool, 'LOOSE-1');
  await svc.syncTechnicianBadges(client, { technicianId: 7, name: 'J', active: true });
  expect(calls.length).toBeGreaterThan(20);
  const bad = calls.filter((c) => /SET\s+badge_id|DELETE\s+FROM\s+badge_registrations|UPDATE\s+transactions/i.test(c.sql));
  expect(bad).toEqual([]);
});
