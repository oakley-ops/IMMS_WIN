#!/usr/bin/env node
//
// Compares a filled-in count sheet against its snapshot and reports the variances.
// Changes nothing in the database - this step is for reading, before you decide.
//
//   node scripts/inventory-count/reconcile-count.js --ref 20261206 [--db <name>] [--dir <dir>]
//
// Reads  count-sheet-<ref>.csv  (the one you typed your counts into)
//        snapshot-<ref>.json    (the expected quantities, frozen at generation)
// Writes variances-<ref>.csv    (every line that needs a decision)

const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');
const { createPool, announce } = require('./db');
const { reconcileCounts } = require('../../src/services/inventoryCount/reconcile');

function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i !== -1 ? process.argv[i + 1] : fallback;
}

function money(n) {
  const s = `$${Math.abs(n).toFixed(2)}`;
  return n < 0 ? `-${s}` : s;
}

function pad(s, width) {
  const str = String(s ?? '');
  return str.length > width ? str.slice(0, width - 1) + '…' : str.padEnd(width);
}

function csvCell(value) {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function loadInputs(dir, ref) {
  const csvFile = path.join(dir, `count-sheet-${ref}.csv`);
  const snapFile = path.join(dir, `snapshot-${ref}.json`);

  for (const f of [csvFile, snapFile]) {
    if (!fs.existsSync(f)) throw new Error(`Missing ${f}`);
  }

  const snapshot = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
  const rows = parse(fs.readFileSync(csvFile, 'utf8').replace(/^﻿/, ''), {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  return { snapshot, rows, csvFile, snapFile };
}

async function main() {
  const ref = argValue('--ref');
  if (!ref) {
    console.error('Usage: reconcile-count.js --ref <YYYYMMDD> [--db <name>] [--dir <dir>]');
    process.exit(1);
  }

  const dir = argValue('--dir', path.join(__dirname, '..', '..', 'count-sheets'));
  const { pool, database } = createPool();
  announce('reconcile-count', database);

  try {
    const { snapshot, rows } = loadInputs(dir, ref);

    if (snapshot.database !== database) {
      console.error(`  REFUSED: the snapshot was taken from "${snapshot.database}"`);
      console.error(`           but this run is connected to "${database}".`);
      console.error('           Reconciling across databases would compare unrelated numbers.');
      process.exitCode = 1;
      return;
    }

    // Live quantities now, so a part that was transacted while the sheet was out
    // gets quarantined instead of having its real movement overwritten.
    const { rows: liveRows } = await pool.query(
      `SELECT part_id, quantity FROM parts WHERE part_id = ANY($1::int[])`,
      [snapshot.parts.map((p) => p.part_id)]
    );
    const live = new Map(liveRows.map((r) => [r.part_id, r.quantity]));

    const result = reconcileCounts({ rows, snapshot: snapshot.parts, live });
    const s = result.summary;

    console.log(`  reference        ${snapshot.reference}`);
    console.log(`  sheet generated  ${new Date(snapshot.generated_at).toLocaleString()}`);
    console.log('');
    console.log(`  on the sheet     ${s.on_sheet}`);
    console.log(`  counted          ${s.counted}  (${((s.counted / s.on_sheet) * 100).toFixed(1)}% coverage)`);
    console.log(`    agreed         ${s.matched}`);
    console.log(`    variances      ${s.variances}`);
    console.log(`  not counted      ${s.not_counted}  (left blank - quantities untouched)`);
    console.log(`  quarantined      ${s.quarantined}  (moved in the system mid-count)`);
    console.log(`  rejected         ${s.rejected}  (unusable rows)`);
    console.log('');
    console.log(`  net variance     ${s.net_variance_units} units, ${money(s.net_variance_value)}`);
    console.log(`    shortages      ${money(s.shortage_value)}`);
    console.log(`    overages       ${money(s.overage_value)}`);
    console.log('');

    if (result.rejected.length) {
      console.log('  REJECTED ROWS - fix these in the CSV and re-run:');
      for (const r of result.rejected) {
        console.log(`    part ${r.part_id}: ${r.reason}`);
      }
      console.log('');
    }

    if (result.quarantined.length) {
      console.log('  QUARANTINED - the system quantity changed after the sheet was printed.');
      console.log('  Someone transacted these while you were counting. Decide each one by hand:');
      for (const q of result.quarantined) {
        console.log(
          `    ${pad(q.part_number, 20)} ${pad(q.location, 10)} ` +
            `sheet-time ${q.snapshot_qty} -> now ${q.live_qty}, you counted ${q.counted}`
        );
      }
      console.log('');
    }

    if (result.toPost.length) {
      console.log('  VARIANCES, biggest dollar impact first:');
      console.log(
        `    ${pad('PART NUMBER', 20)} ${pad('LOCATION', 10)} ${pad('EXPECTED', 9)} ` +
          `${pad('COUNTED', 8)} ${pad('DIFF', 6)} VALUE`
      );
      for (const p of result.toPost) {
        console.log(
          `    ${pad(p.part_number, 20)} ${pad(p.location, 10)} ${pad(p.expected, 9)} ` +
            `${pad(p.counted, 8)} ${pad(p.variance > 0 ? `+${p.variance}` : p.variance, 6)} ` +
            `${money(p.variance_value)}`
        );
      }
      console.log('');
    }

    const outFile = path.join(dir, `variances-${ref}.csv`);
    const header = [
      'bucket',
      'part_id',
      'part_number',
      'name',
      'location',
      'expected',
      'counted',
      'variance',
      'variance_value',
      'note',
    ];
    const lines = [header.join(',')];
    const push = (bucket, r, note = '') =>
      lines.push(
        [
          bucket,
          r.part_id,
          csvCell(r.part_number),
          csvCell(r.name),
          csvCell(r.location),
          r.expected ?? r.snapshot_qty ?? r.expected_qty ?? '',
          r.counted ?? '',
          r.variance ?? '',
          r.variance_value ?? '',
          csvCell(note),
        ].join(',')
      );

    for (const r of result.toPost) push('variance', r);
    for (const r of result.quarantined) push('quarantined', r, `system moved ${r.snapshot_qty} -> ${r.live_qty}`);
    for (const r of result.rejected) push('rejected', r, r.reason);
    for (const r of result.notCounted) push('not_counted', r, 'left blank on the sheet');

    fs.writeFileSync(outFile, '﻿' + lines.join('\r\n') + '\r\n', 'utf8');
    console.log(`  full report      ${outFile}`);
    console.log('');

    if (result.rejected.length) {
      console.log('  Fix the rejected rows before posting - posting ignores them.');
    } else if (result.toPost.length) {
      console.log('  Looks right? Post it with:');
      console.log(`    node scripts/inventory-count/post-count-adjustments.js --ref ${ref} --confirm`);
    } else {
      console.log('  No variances to post.');
    }
    console.log('');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
