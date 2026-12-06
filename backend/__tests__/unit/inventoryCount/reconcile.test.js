const { reconcileCounts } = require('../../../src/services/inventoryCount/reconcile');

// A snapshot row is what the sheet was generated from: the expected quantity
// frozen at generation time, plus the identity we re-verify on the way back in.
function snap(overrides = {}) {
  return {
    part_id: 1,
    part_number: 'ABC-123',
    name: 'Widget',
    expected_qty: 10,
    unit_cost: 2.5,
    location: 'D1A1',
    ...overrides,
  };
}

function run({ rows, snapshot, live }) {
  return reconcileCounts({
    rows,
    snapshot,
    live: live || new Map(snapshot.map((s) => [s.part_id, s.expected_qty])),
  });
}

describe('reconcileCounts - counting outcomes', () => {
  it('treats a count equal to the expected quantity as matched and posts nothing', () => {
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: '10' }],
      snapshot: [snap()],
    });

    expect(result.matched).toHaveLength(1);
    expect(result.toPost).toHaveLength(0);
  });

  it('posts a variance when the count differs from the expected quantity', () => {
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: '7' }],
      snapshot: [snap({ expected_qty: 10, unit_cost: 2.5 })],
    });

    expect(result.toPost).toHaveLength(1);
    expect(result.toPost[0]).toMatchObject({
      part_id: 1,
      expected: 10,
      counted: 7,
      variance: -3,
      variance_value: -7.5,
    });
  });

  it('leaves a blank count alone instead of zeroing the part', () => {
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: '' }],
      snapshot: [snap()],
    });

    expect(result.notCounted).toHaveLength(1);
    expect(result.toPost).toHaveLength(0);
    expect(result.rejected).toHaveLength(0);
  });

  it('treats an explicit zero as a real count of an empty bin', () => {
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: '0' }],
      snapshot: [snap({ expected_qty: 4 })],
    });

    expect(result.toPost).toHaveLength(1);
    expect(result.toPost[0]).toMatchObject({ counted: 0, variance: -4 });
    expect(result.notCounted).toHaveLength(0);
  });

  it('counts a part the system thought was empty as an overage', () => {
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: '3' }],
      snapshot: [snap({ expected_qty: 0 })],
    });

    expect(result.toPost[0]).toMatchObject({ expected: 0, counted: 3, variance: 3 });
  });

  it('reports a part that was on the sheet but missing from the returned file', () => {
    const result = run({
      rows: [],
      snapshot: [snap()],
    });

    expect(result.notCounted).toHaveLength(1);
    expect(result.notCounted[0]).toMatchObject({ part_id: 1 });
  });
});

describe('reconcileCounts - guards against a mangled spreadsheet', () => {
  it('rejects a row whose part number no longer matches its part id', () => {
    // This is what a sorted or shifted spreadsheet looks like on the way back:
    // the id and the number no longer describe the same part.
    const result = run({
      rows: [{ part_id: '1', part_number: 'WRONG-999', counted_qty: '5' }],
      snapshot: [snap({ part_id: 1, part_number: 'ABC-123' })],
    });

    expect(result.toPost).toHaveLength(0);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0].reason).toMatch(/part number/i);
  });

  it('rejects a row for a part id that was never on the sheet', () => {
    const result = run({
      rows: [{ part_id: '999', part_number: 'XYZ-1', counted_qty: '5' }],
      snapshot: [snap({ part_id: 1 })],
    });

    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0].reason).toMatch(/not on the sheet/i);
  });

  it('rejects a count that is not a number', () => {
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: 'about 5' }],
      snapshot: [snap()],
    });

    expect(result.toPost).toHaveLength(0);
    expect(result.rejected[0].reason).toMatch(/not a number/i);
  });

  it('rejects a negative count', () => {
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: '-2' }],
      snapshot: [snap()],
    });

    expect(result.rejected[0].reason).toMatch(/negative/i);
  });

  it('rejects a fractional count of a whole-unit part', () => {
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: '2.5' }],
      snapshot: [snap()],
    });

    expect(result.rejected[0].reason).toMatch(/whole number/i);
  });

  it('rejects duplicate rows for the same part rather than picking one', () => {
    const result = run({
      rows: [
        { part_id: '1', part_number: 'ABC-123', counted_qty: '5' },
        { part_id: '1', part_number: 'ABC-123', counted_qty: '8' },
      ],
      snapshot: [snap()],
    });

    expect(result.toPost).toHaveLength(0);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0].reason).toMatch(/more than once/i);
  });

  it('quarantines a part that moved in the system during the count', () => {
    // Someone pulled stock while the sheet was out: posting the counted number
    // as an absolute quantity would silently erase that real transaction.
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: '7' }],
      snapshot: [snap({ part_id: 1, expected_qty: 10 })],
      live: new Map([[1, 8]]),
    });

    expect(result.toPost).toHaveLength(0);
    expect(result.quarantined).toHaveLength(1);
    expect(result.quarantined[0]).toMatchObject({
      part_id: 1,
      snapshot_qty: 10,
      live_qty: 8,
      counted: 7,
    });
  });

  it('still posts a part whose live quantity is unchanged', () => {
    const result = run({
      rows: [{ part_id: '1', part_number: 'ABC-123', counted_qty: '7' }],
      snapshot: [snap({ part_id: 1, expected_qty: 10 })],
      live: new Map([[1, 10]]),
    });

    expect(result.quarantined).toHaveLength(0);
    expect(result.toPost).toHaveLength(1);
  });
});

describe('reconcileCounts - summary', () => {
  it('summarises coverage and the net variance in units and dollars', () => {
    const snapshot = [
      snap({ part_id: 1, part_number: 'A', expected_qty: 10, unit_cost: 1 }),
      snap({ part_id: 2, part_number: 'B', expected_qty: 5, unit_cost: 10 }),
      snap({ part_id: 3, part_number: 'C', expected_qty: 2, unit_cost: 100 }),
    ];
    const result = run({
      rows: [
        { part_id: '1', part_number: 'A', counted_qty: '10' }, // matched
        { part_id: '2', part_number: 'B', counted_qty: '3' }, // short 2 = -$20
        { part_id: '3', part_number: 'C', counted_qty: '' }, // not counted
      ],
      snapshot,
    });

    expect(result.summary).toMatchObject({
      on_sheet: 3,
      counted: 2,
      matched: 1,
      variances: 1,
      not_counted: 1,
      net_variance_units: -2,
      net_variance_value: -20,
      shortage_value: -20,
      overage_value: 0,
    });
  });

  it('reports shortages and overages separately so they do not cancel out', () => {
    const snapshot = [
      snap({ part_id: 1, part_number: 'A', expected_qty: 10, unit_cost: 1 }),
      snap({ part_id: 2, part_number: 'B', expected_qty: 10, unit_cost: 1 }),
    ];
    const result = run({
      rows: [
        { part_id: '1', part_number: 'A', counted_qty: '5' }, // -$5
        { part_id: '2', part_number: 'B', counted_qty: '15' }, // +$5
      ],
      snapshot,
    });

    expect(result.summary).toMatchObject({
      net_variance_value: 0,
      shortage_value: -5,
      overage_value: 5,
    });
  });

  it('orders the variances to post by absolute dollar impact', () => {
    const snapshot = [
      snap({ part_id: 1, part_number: 'A', expected_qty: 10, unit_cost: 1 }),
      snap({ part_id: 2, part_number: 'B', expected_qty: 10, unit_cost: 50 }),
      snap({ part_id: 3, part_number: 'C', expected_qty: 10, unit_cost: 5 }),
    ];
    const result = run({
      rows: [
        { part_id: '1', part_number: 'A', counted_qty: '9' },
        { part_id: '2', part_number: 'B', counted_qty: '9' },
        { part_id: '3', part_number: 'C', counted_qty: '9' },
      ],
      snapshot,
    });

    expect(result.toPost.map((p) => p.part_number)).toEqual(['B', 'C', 'A']);
  });
});

