const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const roleAuthorization = require('../middleware/roleMiddleware');
const { pool } = require('../../db');
const { normalizeBadgeId } = require('../services/badgeAuth/badgeAuthService');
const badgeAdmin = require('../services/badges/badgeAdminService');

router.use(authMiddleware, roleAuthorization(['admin']));

const BAD_NUMBER = 'A badge number is required';
const BAD_NAME = 'A name is required';

function normalizeName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  return name.length >= 1 && name.length <= 255 ? name : null;
}

function sendError(res, error) {
  if (error instanceof badgeAdmin.BadgeAdminError) {
    const body = { error: error.message };
    if (error.code) body.code = error.code;
    if (error.holder) body.holder = error.holder;
    return res.status(error.status).json(body);
  }
  console.error('Badge admin error:', error);
  return res.status(500).json({ error: 'Badge update failed' });
}

// Wraps a handler so thrown errors become the standard error body.
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    sendError(res, error);
  }
};

// Returns the technician id as a number, or null when it isn't a positive whole number.
function parseTechnicianId(raw) {
  return /^[1-9]\d*$/.test(String(raw)) ? Number(raw) : null;
}

router.get('/', handle(async (req, res) => {
  res.json(await badgeAdmin.listActiveBadges(pool));
}));

router.put('/technicians/:technicianId', handle(async (req, res) => {
  const technicianId = parseTechnicianId(req.params.technicianId);
  if (technicianId === null) return res.status(404).json({ error: 'Technician not found' });
  const badgeId = normalizeBadgeId((req.body || {}).badge_id);
  if (!badgeId) return res.status(400).json({ error: BAD_NUMBER });
  res.json(await badgeAdmin.setTechnicianBadge(pool, technicianId, badgeId));
}));

router.delete('/technicians/:technicianId', handle(async (req, res) => {
  const technicianId = parseTechnicianId(req.params.technicianId);
  if (technicianId === null) return res.status(404).json({ error: 'Technician not found' });
  res.json(await badgeAdmin.removeTechnicianBadge(pool, technicianId));
}));

router.post('/operators', handle(async (req, res) => {
  const body = req.body || {};
  const badgeId = normalizeBadgeId(body.badge_id);
  if (!badgeId) return res.status(400).json({ error: BAD_NUMBER });
  const personName = normalizeName(body.person_name);
  if (!personName) return res.status(400).json({ error: BAD_NAME });
  res.status(201).json(await badgeAdmin.createOperatorBadge(pool, { badgeId, personName }));
}));

router.put('/operators/:badgeId', handle(async (req, res) => {
  const body = req.body || {};
  const changes = {};
  if (body.badge_id === undefined && body.person_name === undefined) {
    return res.status(400).json({ error: 'A badge number or name is required' });
  }
  if (body.badge_id !== undefined) {
    changes.badgeId = normalizeBadgeId(body.badge_id);
    if (!changes.badgeId) return res.status(400).json({ error: BAD_NUMBER });
  }
  if (body.person_name !== undefined) {
    changes.personName = normalizeName(body.person_name);
    if (!changes.personName) return res.status(400).json({ error: BAD_NAME });
  }
  const current = normalizeBadgeId(req.params.badgeId);
  if (!current) return res.status(404).json({ error: 'Operator badge not found' });
  res.json(await badgeAdmin.updateOperatorBadge(pool, current, changes));
}));

router.delete('/operators/:badgeId', handle(async (req, res) => {
  const current = normalizeBadgeId(req.params.badgeId);
  if (!current) return res.status(404).json({ error: 'Operator badge not found' });
  res.json(await badgeAdmin.removeOperatorBadge(pool, current));
}));

// "Not linked" technician badges (no technician_id) can be turned off from their row.
router.delete('/unlinked/:badgeId', handle(async (req, res) => {
  const current = normalizeBadgeId(req.params.badgeId);
  if (!current) return res.status(404).json({ error: 'Badge not found' });
  res.json(await badgeAdmin.removeUnlinkedTechnicianBadge(pool, current));
}));

module.exports = router;
