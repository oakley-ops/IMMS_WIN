const {
  PERFORMED_BY_COLUMNS,
  PERFORMED_BY_JOINS,
  performedBy,
  withPerformedBy,
} = require('../../../src/services/transactions/performedBy');

describe('performedBy', () => {
  test('the technician name wins', () => {
    expect(
      performedBy({
        technician_name: 'J. Smith',
        performed_by_username: 'tech',
        performed_by_reference: 'MC-42',
      })
    ).toBe('J. Smith');
  });

  test('falls back to the username', () => {
    expect(performedBy({ performed_by_username: 'admin' })).toBe('admin');
  });

  test('labels maintenance-call rows', () => {
    expect(performedBy({ performed_by_reference: 'MC-42' })).toBe('Maintenance call MC-42');
  });

  test('returns null when nothing is known', () => {
    expect(performedBy({})).toBeNull();
    expect(performedBy({ performed_by_reference: 'PO-7' })).toBeNull();
  });

  test('the join compares user ids as text', () => {
    expect(PERFORMED_BY_JOINS).toMatch(/u\.user_id::text = t\.user_id::text/);
    expect(PERFORMED_BY_JOINS).toMatch(/tech\.technician_id = t\.technician_id/);
    expect(PERFORMED_BY_COLUMNS).toMatch(/tech\.name AS technician_name/);
  });

  test('withPerformedBy adds performed_by to every row', () => {
    const rows = withPerformedBy([{ technician_name: 'A' }, {}]);
    expect(rows.map((r) => r.performed_by)).toEqual(['A', null]);
  });
});
