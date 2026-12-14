class PartNotFoundError extends Error {
  constructor() {
    super('Part not found');
    this.name = 'PartNotFoundError';
  }
}

class InsufficientStockError extends Error {
  constructor(available, requested) {
    super('Not enough quantity available');
    this.name = 'InsufficientStockError';
    this.available = available;
    this.requested = requested;
  }
}

const INSERT_TRANSACTION = `
  INSERT INTO transactions (
    part_id, machine_id, quantity, type, notes, reference_number,
    user_id, technician_id, badge_id
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
  RETURNING *`;

// Runs fn(client) inside one real transaction on a single pooled client.
async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      // keep the original error
    }
    throw err;
  } finally {
    client.release();
  }
}

async function lockPart(client, partId) {
  const { rows } = await client.query(
    'SELECT quantity, name FROM parts WHERE part_id = $1 FOR UPDATE',
    [partId]
  );
  if (rows.length === 0) throw new PartNotFoundError();
  return rows[0];
}

function recordUsage(pool, { partId, quantity, machineId, notes, referenceNumber, actor }) {
  return withTransaction(pool, async (client) => {
    const part = await lockPart(client, partId);
    if (part.quantity < quantity) throw new InsufficientStockError(part.quantity, quantity);

    await client.query(
      'UPDATE parts SET quantity = quantity - $1, updated_at = CURRENT_TIMESTAMP WHERE part_id = $2',
      [quantity, partId]
    );
    const { rows } = await client.query(INSERT_TRANSACTION, [
      partId, machineId, quantity, 'usage', notes, referenceNumber,
      actor.userId, actor.technicianId, actor.badgeId,
    ]);
    return rows[0];
  });
}

function recordReturn(pool, { partId, quantity, notes, referenceNumber, actor }) {
  return withTransaction(pool, async (client) => {
    const part = await lockPart(client, partId);

    await client.query(
      'UPDATE parts SET quantity = quantity + $1, updated_at = CURRENT_TIMESTAMP WHERE part_id = $2',
      [quantity, partId]
    );
    const { rows } = await client.query(INSERT_TRANSACTION, [
      partId, null, quantity, 'return', notes, referenceNumber,
      actor.userId, actor.technicianId, actor.badgeId,
    ]);
    return { transaction: rows[0], partName: part.name };
  });
}

module.exports = { PartNotFoundError, InsufficientStockError, recordUsage, recordReturn };
