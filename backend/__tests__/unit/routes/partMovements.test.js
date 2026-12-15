process.env.JWT_SECRET = 'test';

jest.mock('../../../db', () => ({ pool: {} }));
jest.mock('../../../src/services/inventory/inventoryEvents', () => ({ notifyInventoryChange: jest.fn() }));
jest.mock('../../../src/services/inventory/partMovements', () => {
  const a = jest.requireActual('../../../src/services/inventory/partMovements');
  return { ...a, recordUsage: jest.fn(), recordReturn: jest.fn() };
});
jest.mock('../../../src/services/badgeAuth/checkoutActor', () => {
  const a = jest.requireActual('../../../src/services/badgeAuth/checkoutActor');
  return { ...a, resolveCheckoutActor: jest.fn() };
});

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { notifyInventoryChange } = require('../../../src/services/inventory/inventoryEvents');
const movements = require('../../../src/services/inventory/partMovements');
const { resolveCheckoutActor, CheckoutActorError } = require('../../../src/services/badgeAuth/checkoutActor');

const app = express();
app.use(express.json());
app.use('/api/v1/parts', require('../../../src/routes/partMovements'));

const NO_ACTOR = { userId: null, technicianId: null, badgeId: null };
const techToken = () => jwt.sign({ id: 4, username: 'tech', role: 'tech' }, 'test');

describe('part movement routes', () => {
  let savedEnv;
  beforeEach(() => {
    savedEnv = { ...process.env };
    jest.resetAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    resolveCheckoutActor.mockResolvedValue({ ...NO_ACTOR });
    movements.recordUsage.mockResolvedValue({ transaction_id: 99 });
    movements.recordReturn.mockResolvedValue({ transaction: { transaction_id: 99 }, partName: 'Seal' });
  });
  afterEach(() => {
    process.env = savedEnv;
    jest.restoreAllMocks();
  });

  test('an anonymous call (MCS) still records usage, with no actor', async () => {
    const res = await request(app).post('/api/v1/parts/usage').send({
      part_id: 3, quantity: 2, reason: 'Maintenance call resolution', work_order_number: 'MC-12',
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.transaction).toEqual({ transaction_id: 99 });
    expect(resolveCheckoutActor).toHaveBeenCalledWith({}, undefined, expect.any(Object));
    expect(movements.recordUsage).toHaveBeenCalledWith({}, expect.objectContaining({
      partId: 3, quantity: 2, machineId: null, notes: 'Maintenance call resolution',
      referenceNumber: 'MC-12', actor: NO_ACTOR,
    }));
  });

  test('defaults notes and accepts digit strings and a machine id', async () => {
    await request(app).post('/api/v1/parts/usage').send({ part_id: '3', quantity: '2', machine_id: '52' });
    expect(movements.recordUsage).toHaveBeenCalledWith({}, expect.objectContaining({
      partId: 3, quantity: 2, machineId: 52, notes: 'Part used', referenceNumber: null,
    }));
  });

  test('rejects a bad machine_id with 400', async () => {
    const res = await request(app).post('/api/v1/parts/usage').send({ part_id: 3, quantity: 1, machine_id: 'abc' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid machine_id' });
    expect(movements.recordUsage).not.toHaveBeenCalled();
  });

  test('keeps the 400 body MCS reads when stock is short', async () => {
    movements.recordUsage.mockRejectedValue(new movements.InsufficientStockError(1, 2));
    const res = await request(app).post('/api/v1/parts/usage').send({ part_id: 3, quantity: 2 });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Not enough quantity available', available: 1, requested: 2 });
  });

  test('an unknown part is 404', async () => {
    movements.recordUsage.mockRejectedValue(new movements.PartNotFoundError());
    const res = await request(app).post('/api/v1/parts/usage').send({ part_id: 3, quantity: 2 });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Part not found' });
  });

  test('an unexpected failure is 500 with details', async () => {
    movements.recordUsage.mockRejectedValue(new Error('db down'));
    const res = await request(app).post('/api/v1/parts/usage').send({ part_id: 3, quantity: 2 });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to record part usage', details: 'db down' });
    expect(notifyInventoryChange).not.toHaveBeenCalled();
  });

  test('a refused actor stops the checkout before any stock moves', async () => {
    resolveCheckoutActor.mockRejectedValue(new CheckoutActorError(403, 'Swipe your badge to check out parts'));
    const res = await request(app).post('/api/v1/parts/usage').send({ part_id: 3, quantity: 2 });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'Swipe your badge to check out parts' });
    expect(movements.recordUsage).not.toHaveBeenCalled();
  });

  test('requires a badge for tech checkouts only when BADGE_LOGIN_ENABLED is true', async () => {
    process.env.BADGE_LOGIN_ENABLED = 'true';
    await request(app).post('/api/v1/parts/usage').send({ part_id: 3, quantity: 2 });
    expect(resolveCheckoutActor.mock.calls[0][2]).toMatchObject({ requireBadgeForTech: true });

    delete process.env.BADGE_LOGIN_ENABLED;
    await request(app).post('/api/v1/parts/usage').send({ part_id: 3, quantity: 2 });
    expect(resolveCheckoutActor.mock.calls[1][2]).toMatchObject({ requireBadgeForTech: false });
  });

  test.each([[0], [-1], [1.5], ['abc'], [undefined]])(
    'rejects quantity %p with 400',
    async (quantity) => {
      const res = await request(app).post('/api/v1/parts/usage').send({ part_id: 3, quantity });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Invalid request. Required fields: part_id, quantity (> 0)' });
      expect(resolveCheckoutActor).not.toHaveBeenCalled();
      expect(movements.recordUsage).not.toHaveBeenCalled();
    }
  );

  test('notifies inventory listeners after a successful checkout', async () => {
    await request(app).post('/api/v1/parts/usage').send({ part_id: 3, quantity: 2 });
    expect(notifyInventoryChange).toHaveBeenCalledTimes(1);
  });

  describe('POST /return', () => {
    test('needs a session', async () => {
      const res = await request(app).post('/api/v1/parts/return').send({ part_id: 3, quantity: 2 });
      expect(res.status).toBe(401);
      expect(movements.recordReturn).not.toHaveBeenCalled();
    });

    test('records the actor and returns the transaction', async () => {
      const actor = { userId: '4', technicianId: null, badgeId: null };
      resolveCheckoutActor.mockResolvedValue(actor);
      const res = await request(app)
        .post('/api/v1/parts/return')
        .set('Authorization', `Bearer ${techToken()}`)
        .send({ part_id: 3, quantity: 2, original_transaction_id: 55 });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        success: true,
        message: 'Successfully returned 2 units of Seal to inventory',
        transaction: { transaction_id: 99 },
      });
      expect(resolveCheckoutActor.mock.calls[0][2]).toMatchObject({ requireBadgeForTech: false });
      expect(movements.recordReturn).toHaveBeenCalledWith({}, expect.objectContaining({
        partId: 3, quantity: 2, referenceNumber: 55,
        notes: 'Part returned to inventory (unused)', actor,
      }));
      expect(notifyInventoryChange).toHaveBeenCalledTimes(1);
    });

    test('unknown part is 404, other failures 500', async () => {
      const auth = `Bearer ${techToken()}`;
      movements.recordReturn.mockRejectedValueOnce(new movements.PartNotFoundError());
      let res = await request(app).post('/api/v1/parts/return').set('Authorization', auth).send({ part_id: 3, quantity: 2 });
      expect(res.status).toBe(404);
      movements.recordReturn.mockRejectedValueOnce(new Error('boom'));
      res = await request(app).post('/api/v1/parts/return').set('Authorization', auth).send({ part_id: 3, quantity: 2 });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to return parts to inventory', details: 'boom' });
    });

    test('requires a badge for tech returns only when BADGE_LOGIN_ENABLED is true', async () => {
      const auth = `Bearer ${techToken()}`;
      process.env.BADGE_LOGIN_ENABLED = 'true';
      await request(app).post('/api/v1/parts/return').set('Authorization', auth).send({ part_id: 3, quantity: 2 });
      expect(resolveCheckoutActor.mock.calls[0][2]).toMatchObject({
        requireBadgeForTech: true, badgeRequiredMessage: 'Sign in with your badge to return parts',
      });
      delete process.env.BADGE_LOGIN_ENABLED;
      await request(app).post('/api/v1/parts/return').set('Authorization', auth).send({ part_id: 3, quantity: 2 });
      expect(resolveCheckoutActor.mock.calls[1][2]).toMatchObject({ requireBadgeForTech: false });
    });
  });
});
