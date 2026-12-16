jest.mock('../../../db', () => ({ pool: { connect: jest.fn(), query: jest.fn() } }));
jest.mock('../../../src/services/badges/badgeAdminService', () => ({
  syncTechnicianBadges: jest.fn(),
}));

const { pool } = require('../../../db');
const { syncTechnicianBadges } = require('../../../src/services/badges/badgeAdminService');
const controller = require('../../../src/controllers/TechniciansController');

function makeRes() {
  const res = { statusCode: 200 };
  res.status = jest.fn((c) => { res.statusCode = c; return res; });
  res.json = jest.fn(() => res);
  return res;
}

// order records every client call, including the sync, so ordering can be asserted
function makeClient({ existing = [], updated, failUpdate } = {}) {
  const order = [];
  const client = {
    query: jest.fn(async (sql) => {
      order.push(sql.replace(/\s+/g, ' ').trim());
      if (/FROM technicians WHERE name/.test(sql)) return { rows: [] };
      if (/SELECT technician_id, name, active FROM technicians/.test(sql)) return { rows: existing };
      if (/^\s*UPDATE technicians/.test(sql)) {
        if (failUpdate) throw new Error('boom');
        return { rows: updated ? [updated] : [] };
      }
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  syncTechnicianBadges.mockImplementation(async () => { order.push('SYNC'); });
  pool.connect.mockResolvedValue(client);
  return { client, order };
}

describe('technician changes carry over to badges', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('deactivating a technician turns their badges off in the same transaction', async () => {
    const row = { technician_id: 7, name: 'J. Smith', active: false };
    const { client, order } = makeClient({ existing: [{ technician_id: 7, name: 'J. Smith', active: true }], updated: row });
    const res = makeRes();
    await controller.deleteTechnician({ params: { id: '7' } }, res);
    const i = (re) => order.findIndex((q) => (re instanceof RegExp ? re.test(q) : q === re));
    expect(i('BEGIN')).toBeLessThan(i(/^UPDATE technicians SET active = false/));
    expect(i(/^UPDATE technicians SET active = false/)).toBeLessThan(i('SYNC'));
    expect(i('SYNC')).toBeLessThan(i('COMMIT'));
    expect(syncTechnicianBadges).toHaveBeenCalledWith(client, { technicianId: 7, name: 'J. Smith', active: false });
    expect(res.json).toHaveBeenCalledWith({ message: 'Technician deactivated successfully', technician: row });
    expect(client.release).toHaveBeenCalled();
  });

  test('turning Active off in the edit dialog also turns the badge off', async () => {
    const row = { technician_id: 7, name: 'J. Smith', active: false };
    const { client } = makeClient({ updated: row });
    const res = makeRes();
    await controller.updateTechnician({ params: { id: '7' }, body: { name: 'J. Smith', active: false } }, res);
    expect(syncTechnicianBadges).toHaveBeenCalledWith(client, { technicianId: 7, name: 'J. Smith', active: false });
    expect(res.json).toHaveBeenCalledWith(row);
  });

  test('renaming a technician renames their badges', async () => {
    const row = { technician_id: 7, name: 'John Smith', active: true };
    const { client } = makeClient({ updated: row });
    await controller.updateTechnician({ params: { id: '7' }, body: { name: ' John Smith ' } }, makeRes());
    expect(syncTechnicianBadges).toHaveBeenCalledWith(client, { technicianId: 7, name: 'John Smith', active: true });
  });

  test('rolls back when the badge update fails', async () => {
    const { client, order } = makeClient({ updated: { technician_id: 7, name: 'J', active: true } });
    syncTechnicianBadges.mockRejectedValue(new Error('badge boom'));
    const res = makeRes();
    await controller.updateTechnician({ params: { id: '7' }, body: { name: 'J' } }, res);
    expect(order).toContain('ROLLBACK');
    expect(order).not.toContain('COMMIT');
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to update technician' });
    expect(client.release).toHaveBeenCalled();
  });

  test('delete failure keeps the existing 500 body with details and rolls back', async () => {
    const { client, order } = makeClient({ existing: [{ technician_id: 7 }], failUpdate: true });
    const res = makeRes();
    await controller.deleteTechnician({ params: { id: '7' } }, res);
    expect(order).toContain('ROLLBACK');
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to delete technician', details: 'boom' });
    expect(client.release).toHaveBeenCalled();
  });

  test('unchanged responses: 400 on empty name, 400 on duplicate, 404 when missing', async () => {
    const empty = makeRes();
    await controller.updateTechnician({ params: { id: '7' }, body: { name: ' ' } }, empty);
    expect(empty.status).toHaveBeenCalledWith(400);
    expect(empty.json).toHaveBeenCalledWith({ error: 'Technician name is required' });

    const { client } = makeClient({});
    client.query.mockImplementation(async (sql) =>
      /FROM technicians WHERE name/.test(sql) ? { rows: [{ technician_id: 9 }] } : { rows: [] });
    const dup = makeRes();
    await controller.updateTechnician({ params: { id: '7' }, body: { name: 'Dup' } }, dup);
    expect(dup.status).toHaveBeenCalledWith(400);
    expect(dup.json).toHaveBeenCalledWith({ error: 'A technician with this name already exists' });
    expect(client.release).toHaveBeenCalled();

    makeClient({ updated: undefined });
    const missing = makeRes();
    await controller.updateTechnician({ params: { id: '7' }, body: { name: 'Nobody' } }, missing);
    expect(missing.status).toHaveBeenCalledWith(404);
    expect(missing.json).toHaveBeenCalledWith({ error: 'Technician not found' });
    expect(syncTechnicianBadges).not.toHaveBeenCalled();

    makeClient({ existing: [] });
    const delMissing = makeRes();
    await controller.deleteTechnician({ params: { id: '7' } }, delMissing);
    expect(delMissing.status).toHaveBeenCalledWith(404);
  });

  test('update: a failing pool.connect still answers with the old 500', async () => {
    pool.connect.mockRejectedValue(new Error('no db'));
    const res = makeRes();
    await controller.updateTechnician({ params: { id: '7' }, body: { name: 'J' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to update technician' });
  });

  test('delete: a failing pool.connect still answers with the old 500 and details', async () => {
    pool.connect.mockRejectedValue(new Error('no db'));
    const res = makeRes();
    await controller.deleteTechnician({ params: { id: '7' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to delete technician', details: 'no db' });
  });

  test('update: a non-string name still answers with the old 500', async () => {
    const res = makeRes();
    await controller.updateTechnician({ params: { id: '7' }, body: { name: 5 } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to update technician' });
  });
});
