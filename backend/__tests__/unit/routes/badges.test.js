process.env.JWT_SECRET = 'test';

jest.mock('../../../db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../src/services/badges/badgeAdminService', () => ({
  ...jest.requireActual('../../../src/services/badges/badgeAdminService'),
  listActiveBadges: jest.fn(),
  setTechnicianBadge: jest.fn(),
  removeTechnicianBadge: jest.fn(),
  createOperatorBadge: jest.fn(),
  updateOperatorBadge: jest.fn(),
  removeOperatorBadge: jest.fn(),
  removeUnlinkedTechnicianBadge: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { pool } = require('../../../db');
const svc = require('../../../src/services/badges/badgeAdminService');

const app = express();
app.use(express.json());
app.use('/api/v1/badges', require('../../../src/routes/badges'));

const token = (id = 1) => jwt.sign({ id }, 'test');
const asRole = (role) => pool.query.mockResolvedValue({ rows: [{ user_id: 1, username: 'u', role }] });
const auth = () => ({ Authorization: `Bearer ${token()}` });

describe('badge admin routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    asRole('admin');
  });
  afterEach(() => jest.restoreAllMocks());

  test('only admins can manage badges', async () => {
    asRole('tech');
    const res = await request(app).get('/api/v1/badges').set(auth());
    expect(res.status).toBe(403);
    expect(svc.listActiveBadges).not.toHaveBeenCalled();
  });

  test('GET lists active badges', async () => {
    svc.listActiveBadges.mockResolvedValue([{ badge_id: 'A' }]);
    const res = await request(app).get('/api/v1/badges').set(auth());
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ badge_id: 'A' }]);
  });

  test('PUT /technicians/:id passes the trimmed badge number', async () => {
    svc.setTechnicianBadge.mockResolvedValue({ badge_id: '3F2A91C07B44' });
    const res = await request(app).put('/api/v1/badges/technicians/7').set(auth()).send({ badge_id: '  3F2A91C07B44 ' });
    expect(res.status).toBe(200);
    expect(svc.setTechnicianBadge).toHaveBeenCalledWith(expect.anything(), 7, '3F2A91C07B44');
  });

  test('a conflict comes back as 409 with the holder', async () => {
    svc.setTechnicianBadge.mockRejectedValue(
      new svc.BadgeAdminError(409, 'This badge is already assigned to R. Lopez', { code: 'badge_in_use', holder: 'R. Lopez' })
    );
    const res = await request(app).put('/api/v1/badges/technicians/7').set(auth()).send({ badge_id: 'B-2' });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'This badge is already assigned to R. Lopez', code: 'badge_in_use', holder: 'R. Lopez' });
  });

  test('rejects an empty badge number with 400', async () => {
    const res = await request(app).put('/api/v1/badges/technicians/7').set(auth()).send({ badge_id: '   ' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'A badge number is required' });
    expect(svc.setTechnicianBadge).not.toHaveBeenCalled();
  });

  test('a technician id that is not a positive whole number is a 404', async () => {
    const res = await request(app).put('/api/v1/badges/technicians/abc').set(auth()).send({ badge_id: 'B-1' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Technician not found' });
  });

  test('DELETE /technicians/:id turns the badge off', async () => {
    svc.removeTechnicianBadge.mockResolvedValue({ turnedOff: 1 });
    const res = await request(app).delete('/api/v1/badges/technicians/7').set(auth());
    expect(res.body).toEqual({ turnedOff: 1 });
    expect(svc.removeTechnicianBadge).toHaveBeenCalledWith(expect.anything(), 7);
  });

  test('POST /operators requires a name', async () => {
    const res = await request(app).post('/api/v1/badges/operators').set(auth()).send({ badge_id: 'OP-1', person_name: '  ' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'A name is required' });
    const tooLong = await request(app).post('/api/v1/badges/operators').set(auth()).send({ badge_id: 'OP-1', person_name: 'x'.repeat(256) });
    expect(tooLong.status).toBe(400);
    expect(svc.createOperatorBadge).not.toHaveBeenCalled();
  });

  test('POST /operators creates with 201 and trimmed values', async () => {
    svc.createOperatorBadge.mockResolvedValue({ badge_id: 'OP-1' });
    const res = await request(app).post('/api/v1/badges/operators').set(auth()).send({ badge_id: ' OP-1 ', person_name: ' R. Lopez ' });
    expect(res.status).toBe(201);
    expect(svc.createOperatorBadge).toHaveBeenCalledWith(expect.anything(), { badgeId: 'OP-1', personName: 'R. Lopez' });
  });

  test('PUT /operators/:badgeId validates which fields were given', async () => {
    const none = await request(app).put('/api/v1/badges/operators/OP-1').set(auth()).send({});
    expect(none.status).toBe(400);
    expect(none.body).toEqual({ error: 'A badge number or name is required' });
    const badNum = await request(app).put('/api/v1/badges/operators/OP-1').set(auth()).send({ badge_id: '' });
    expect(badNum.body).toEqual({ error: 'A badge number is required' });
    const badName = await request(app).put('/api/v1/badges/operators/OP-1').set(auth()).send({ person_name: '' });
    expect(badName.body).toEqual({ error: 'A name is required' });
    svc.updateOperatorBadge.mockResolvedValue({ badge_id: 'OP-2' });
    const ok = await request(app).put('/api/v1/badges/operators/OP-1').set(auth()).send({ badge_id: ' OP-2 ' });
    expect(ok.status).toBe(200);
    expect(svc.updateOperatorBadge).toHaveBeenCalledWith(expect.anything(), 'OP-1', { badgeId: 'OP-2' });
  });

  test('DELETE /operators/:badgeId turns the badge off', async () => {
    svc.removeOperatorBadge.mockResolvedValue({ turnedOff: 0 });
    const res = await request(app).delete('/api/v1/badges/operators/OP-1').set(auth());
    expect(res.body).toEqual({ turnedOff: 0 });
  });

  test('DELETE /unlinked/:badgeId turns a "Not linked" badge off', async () => {
    svc.removeUnlinkedTechnicianBadge.mockResolvedValue({ turnedOff: 1 });
    const res = await request(app).delete('/api/v1/badges/unlinked/LOOSE-1234').set(auth());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ turnedOff: 1 });
    expect(svc.removeUnlinkedTechnicianBadge).toHaveBeenCalledWith(expect.anything(), 'LOOSE-1234');
    expect(svc.removeOperatorBadge).not.toHaveBeenCalled();
  });

  test('DELETE /unlinked/:badgeId passes a miss (a linked badge) through as turnedOff 0', async () => {
    svc.removeUnlinkedTechnicianBadge.mockResolvedValue({ turnedOff: 0 });
    const res = await request(app).delete('/api/v1/badges/unlinked/LINKED-999').set(auth());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ turnedOff: 0 });
  });

  test('DELETE /unlinked/:badgeId is admin only', async () => {
    asRole('tech');
    const res = await request(app).delete('/api/v1/badges/unlinked/LOOSE-1234').set(auth());
    expect(res.status).toBe(403);
    expect(svc.removeUnlinkedTechnicianBadge).not.toHaveBeenCalled();
  });

  test('unexpected failures are a generic 500', async () => {
    svc.listActiveBadges.mockRejectedValue(new Error('db down'));
    const res = await request(app).get('/api/v1/badges').set(auth());
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Badge update failed' });
  });
});
