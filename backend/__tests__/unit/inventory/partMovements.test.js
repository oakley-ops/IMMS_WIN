const {
  recordUsage,
  recordReturn,
  PartNotFoundError,
  InsufficientStockError,
} = require('../../../src/services/inventory/partMovements');

function makePool({ locked = [{ quantity: 5, name: 'Seal' }], failInsert = false } = {}) {
  const calls = [];
  const client = {
    query: jest.fn(async (sql, params) => {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (/FOR UPDATE/.test(sql)) return { rows: locked };
      if (/INSERT INTO transactions/.test(sql)) {
        if (failInsert) throw new Error('insert failed');
        return { rows: [{ transaction_id: 99 }] };
      }
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  const pool = { connect: jest.fn(async () => client) };
  return { pool, client, calls };
}

const actor = { userId: '9', technicianId: 7, badgeId: 'B-1' };

describe('recordUsage', () => {
  test('locks the part row, decrements, and stamps the actor in one transaction', async () => {
    const { pool, client, calls } = makePool();
    const tx = await recordUsage(pool, {
      partId: 3, quantity: 2, machineId: 52, notes: 'slow cylinder', referenceNumber: null, actor,
    });
    expect(tx).toEqual({ transaction_id: 99 });
    expect(calls[0].sql).toBe('BEGIN');
    expect(calls[1].sql).toMatch(/SELECT .* FOR UPDATE/);
    expect(calls[2].sql).toMatch(/UPDATE parts SET quantity = quantity - \$1/);
    expect(calls[3].sql).toMatch(/INSERT INTO transactions/);
    expect(calls[3].params).toEqual([3, 52, 2, 'usage', 'slow cylinder', null, '9', 7, 'B-1']);
    expect(calls[4].sql).toBe('COMMIT');
    expect(calls).toHaveLength(5);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('refuses more than the locked row holds and rolls back', async () => {
    const { pool, client, calls } = makePool({ locked: [{ quantity: 1, name: 'Seal' }] });
    await expect(
      recordUsage(pool, { partId: 3, quantity: 2, machineId: null, notes: 'n', referenceNumber: null, actor })
    ).rejects.toMatchObject({ name: 'InsufficientStockError', available: 1, requested: 2 });
    const sqls = calls.map((c) => c.sql);
    expect(sqls).toContain('ROLLBACK');
    expect(sqls.some((s) => /^UPDATE/.test(s))).toBe(false);
    expect(sqls.some((s) => /INSERT/.test(s))).toBe(false);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('throws PartNotFoundError for an unknown part', async () => {
    const { pool, calls } = makePool({ locked: [] });
    await expect(
      recordUsage(pool, { partId: 3, quantity: 2, machineId: null, notes: 'n', referenceNumber: null, actor })
    ).rejects.toBeInstanceOf(PartNotFoundError);
    expect(calls.map((c) => c.sql)).toContain('ROLLBACK');
  });

  test('rolls back and releases the client when the insert fails', async () => {
    const { pool, client, calls } = makePool({ failInsert: true });
    await expect(
      recordUsage(pool, { partId: 3, quantity: 2, machineId: null, notes: 'n', referenceNumber: null, actor })
    ).rejects.toThrow('insert failed');
    const sqls = calls.map((c) => c.sql);
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});

describe('recordReturn', () => {
  test('adds stock and stamps the actor', async () => {
    const { pool, calls, client } = makePool();
    const result = await recordReturn(pool, { partId: 3, quantity: 2, notes: 'back', referenceNumber: 'WO-1', actor });
    expect(result).toEqual({ transaction: { transaction_id: 99 }, partName: 'Seal' });
    expect(calls.some((c) => /UPDATE parts SET quantity = quantity \+ \$1/.test(c.sql))).toBe(true);
    const insert = calls.find((c) => /INSERT INTO transactions/.test(c.sql));
    expect(insert.params).toEqual([3, null, 2, 'return', 'back', 'WO-1', '9', 7, 'B-1']);
    expect(calls[calls.length - 1].sql).toBe('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});

describe('error classes', () => {
  test('InsufficientStockError carries available and requested', () => {
    const e = new InsufficientStockError(1, 2);
    expect(e).toMatchObject({ available: 1, requested: 2 });
  });
});
