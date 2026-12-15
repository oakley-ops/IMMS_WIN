const express = require('express');
const { authenticateToken } = require('../../middleware/auth');
const roleAuthorization = require('../middleware/roleMiddleware');
const { pool } = require('../../db');
const { notifyInventoryChange } = require('../services/inventory/inventoryEvents');
const {
  recordUsage,
  recordReturn,
  PartNotFoundError,
  InsufficientStockError,
} = require('../services/inventory/partMovements');
const { resolveCheckoutActor, CheckoutActorError } = require('../services/badgeAuth/checkoutActor');
const { getBadgeConfig } = require('../services/badgeAuth/badgeAuthService');

const router = express.Router();

const INVALID_REQUEST = 'Invalid request. Required fields: part_id, quantity (> 0)';

const isPositiveWhole = (v) =>
  (typeof v === 'number' || typeof v === 'string') && /^\d+$/.test(String(v)) && Number(v) > 0;

const resolveActor = (req, requireBadgeForTech, badgeRequiredMessage) =>
  resolveCheckoutActor(pool, req.headers.authorization, {
    secret: process.env.JWT_SECRET,
    requireBadgeForTech,
    badgeRequiredMessage,
  });

// Maps expected service/actor errors to responses; returns false for anything else.
function sendKnownError(res, err) {
  if (err instanceof CheckoutActorError) {
    res.status(err.status).json({ error: err.message });
  } else if (err instanceof InsufficientStockError) {
    res.status(400).json({
      error: 'Not enough quantity available',
      available: err.available,
      requested: err.requested,
    });
  } else if (err instanceof PartNotFoundError) {
    res.status(404).json({ error: 'Part not found' });
  } else {
    return false;
  }
  return true;
}

// Record parts usage. No auth middleware: MCS calls this server-to-server with no
// Authorization header; a present header is still verified by resolveCheckoutActor.
router.post('/usage', async (req, res) => {
  const { part_id, machine_id, quantity, work_order_number, reason } = req.body;

  if (!isPositiveWhole(part_id) || !isPositiveWhole(quantity)) {
    return res.status(400).json({ error: INVALID_REQUEST });
  }
  let machineId = null;
  if (machine_id !== undefined && machine_id !== null && machine_id !== '') {
    if (!isPositiveWhole(machine_id)) return res.status(400).json({ error: 'Invalid machine_id' });
    machineId = Number(machine_id);
  }

  try {
    const actor = await resolveActor(req, getBadgeConfig().enabled);
    const transaction = await recordUsage(pool, {
      partId: Number(part_id),
      quantity: Number(quantity),
      machineId,
      notes: reason || 'Part used',
      referenceNumber: work_order_number || null,
      actor,
    });
    notifyInventoryChange();
    return res.status(200).json({
      success: true,
      message: 'Part usage recorded successfully',
      transaction,
    });
  } catch (err) {
    if (sendKnownError(res, err)) return undefined;
    console.error('Error recording part usage:', err);
    return res.status(500).json({ error: 'Failed to record part usage', details: err.message });
  }
});

// Return parts to inventory
router.post('/return', authenticateToken, roleAuthorization(['admin', 'tech']), async (req, res) => {
  const { part_id, quantity, reason, original_transaction_id, work_order_number } = req.body;

  if (!isPositiveWhole(part_id) || !isPositiveWhole(quantity)) {
    return res.status(400).json({ error: INVALID_REQUEST });
  }

  try {
    const actor = await resolveActor(req, getBadgeConfig().enabled, 'Sign in with your badge to return parts');
    const { transaction, partName } = await recordReturn(pool, {
      partId: Number(part_id),
      quantity: Number(quantity),
      notes: reason || 'Part returned to inventory (unused)',
      referenceNumber: work_order_number || original_transaction_id || null,
      actor,
    });
    notifyInventoryChange();
    return res.status(200).json({
      success: true,
      message: `Successfully returned ${Number(quantity)} units of ${partName} to inventory`,
      transaction,
    });
  } catch (err) {
    if (sendKnownError(res, err)) return undefined;
    console.error('Error returning parts to inventory:', err);
    return res.status(500).json({ error: 'Failed to return parts to inventory', details: err.message });
  }
});

module.exports = router;
