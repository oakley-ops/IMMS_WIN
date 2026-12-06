// Compares a filled-in count sheet against the snapshot it was generated from.
// Touches no database - it only sorts every line into one of five buckets so the
// variances can be reviewed before anything is posted:
//
//   matched      counted, agrees with the snapshot - nothing to do
//   toPost       counted, disagrees - a real variance to adjust
//   notCounted   left blank on the sheet - quantity must be left alone
//   rejected     the row can't be trusted (see reasons below)
//   quarantined  the part moved in the system while the sheet was out
//
// The rejected bucket is what makes a spreadsheet round-trip safe. Counts come
// back in a file a human typed into, so a row may have been sorted, shifted,
// duplicated or fat-fingered. Every row is matched on part_id and then checked
// against the part number we printed, so a displaced row is reported instead of
// posting a count onto the wrong part.

function round2(n) {
  return Math.round(n * 100) / 100;
}

function reject(rejected, row, reason) {
  rejected.push({ ...row, reason });
}

function findDuplicatePartIds(rows) {
  const seen = new Set();
  const duplicates = new Set();
  for (const row of rows) {
    const id = Number(row.part_id);
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return duplicates;
}

function reconcileCounts({ rows, snapshot, live }) {
  const liveQuantities = live || new Map();
  const snapshotByPartId = new Map(snapshot.map((s) => [s.part_id, s]));

  const matched = [];
  const toPost = [];
  const notCounted = [];
  const rejected = [];
  const quarantined = [];

  // A part counted twice is ambiguous - we will not guess which number is right.
  const duplicates = findDuplicatePartIds(rows);
  for (const id of duplicates) {
    reject(rejected, { part_id: id }, 'appears more than once in the file');
  }

  const rowsByPartId = new Map();
  for (const row of rows) {
    const id = Number(row.part_id);
    if (duplicates.has(id)) continue;

    if (!snapshotByPartId.has(id)) {
      reject(rejected, row, 'part id was not on the sheet');
      continue;
    }
    rowsByPartId.set(id, row);
  }

  for (const s of snapshot) {
    if (duplicates.has(s.part_id)) continue;

    const row = rowsByPartId.get(s.part_id);
    const rawCount = row ? String(row.counted_qty ?? '').trim() : '';

    // A blank box means "did not get to this one", which must never be
    // confused with a counted-and-empty bin.
    if (rawCount === '') {
      notCounted.push(s);
      continue;
    }

    // The identity check: a sorted or shifted row shows up here.
    if (String(row.part_number).trim() !== String(s.part_number).trim()) {
      reject(
        rejected,
        row,
        `part number "${row.part_number}" does not match part id ${s.part_id} ("${s.part_number}") - the row may have shifted`
      );
      continue;
    }

    const counted = Number(rawCount);
    if (Number.isNaN(counted)) {
      reject(rejected, row, `counted value "${rawCount}" is not a number`);
      continue;
    }
    if (counted < 0) {
      reject(rejected, row, 'counted value is negative');
      continue;
    }
    if (!Number.isInteger(counted)) {
      reject(rejected, row, 'counted value must be a whole number');
      continue;
    }

    // If the system quantity moved after the sheet was printed, someone
    // transacted this part mid-count. Posting the counted number as an absolute
    // quantity would erase that transaction, so a human decides instead.
    const liveQty = liveQuantities.get(s.part_id);
    if (liveQty !== undefined && liveQty !== s.expected_qty) {
      quarantined.push({
        part_id: s.part_id,
        part_number: s.part_number,
        name: s.name,
        location: s.location,
        snapshot_qty: s.expected_qty,
        live_qty: liveQty,
        counted,
      });
      continue;
    }

    const variance = counted - s.expected_qty;
    if (variance === 0) {
      matched.push({ ...s, counted });
      continue;
    }

    toPost.push({
      part_id: s.part_id,
      part_number: s.part_number,
      name: s.name,
      location: s.location,
      expected: s.expected_qty,
      counted,
      variance,
      variance_value: round2(variance * Number(s.unit_cost || 0)),
    });
  }

  // Biggest dollar impact first, so the top of the report is where the money is.
  toPost.sort((a, b) => Math.abs(b.variance_value) - Math.abs(a.variance_value));

  const shortageValue = toPost
    .filter((p) => p.variance_value < 0)
    .reduce((sum, p) => sum + p.variance_value, 0);
  const overageValue = toPost
    .filter((p) => p.variance_value > 0)
    .reduce((sum, p) => sum + p.variance_value, 0);

  return {
    matched,
    toPost,
    notCounted,
    rejected,
    quarantined,
    summary: {
      on_sheet: snapshot.length,
      counted: matched.length + toPost.length + quarantined.length,
      matched: matched.length,
      variances: toPost.length,
      not_counted: notCounted.length,
      rejected: rejected.length,
      quarantined: quarantined.length,
      net_variance_units: toPost.reduce((sum, p) => sum + p.variance, 0),
      net_variance_value: round2(shortageValue + overageValue),
      shortage_value: round2(shortageValue),
      overage_value: round2(overageValue),
    },
  };
}

module.exports = { reconcileCounts };
