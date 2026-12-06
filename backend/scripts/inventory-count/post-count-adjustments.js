#!/usr/bin/env node
//
// Posts the variances from a reconciled count. This is the only script here that
// writes to the database.
//
//   node scripts/inventory-count/post-count-adjustments.js --ref 20261206 --confirm
//     [--db <name>] [--dir <dir>] [--user <id>] [--exclude 123,456]
//     [--allow-rejected] [--repost]
//
// The two overrides are deliberately separate. --allow-rejected posts the good
// rows while unusable ones remain in the CSV; --repost is the only way past the
// "this count was already posted" guard. One flag for both would mean reaching
// for it to skip a typo'd row also disarmed the double-post protection.
//
// It re-runs the reconciliation from the snapshot and the CSV rather than trusting
// an intermediate file, so what gets posted is always what the numbers say.
//
// Everything happens in one database transaction: each part's row is locked and
// re-checked against the snapshot before being written, so a part that moved
// between reconciling and posting is skipped rather than overwritten. All rows
// for one count share reference_number COUNT-<ref>, which makes the batch
// reviewable and reversible.
//
// Sign convention: transactions.quantity holds the SIGNED variance here
// (negative = stock was short of the books, positive = more on the shelf than
// the books knew). Other transaction types in this database store a positive
// magnitude and lean on the type for direction, but one count posts corrections
// in both directions, so the sign has to live on the row.

const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');
const { createPool, announce } = require('./db');
const { reconcileCounts } = require('../../src/services/inventoryCount/reconcile');

function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i !== -1 ? process.argv[i + 1] : fallback;
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function money(n) {
  const s = `$${Math.abs(n).toFixed(2)}`;
  return n < 0 ? `-${s}` : s;
}

async function main() {
  const ref = argValue('--ref');
  if (!ref) {
    console.error('Usage: post-count-adjustments.js --ref <YYYYMMDD> --confirm [--db <name>]');
    process.exit(1);
  }

  const dir = argValue('--dir', path.join(__dirname, '..', '..', 'count-sheets'));
  const userId = argValue('--user', 'physical-count');
  const excluded = new Set(
    (argValue('--exclude', '') || '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0)
  );

  const { pool, database } = createPool();
  announce('post-count-adjustments', database);

  const snapshot = JSON.parse(fs.readFileSync(path.join(dir, `snapshot-${ref}.json`), 'utf8'));
  const rows = parse(
    fs.readFileSync(path.join(dir, `count-sheet-${ref}.csv`), 'utf8').replace(/^﻿/, ''),
    { columns: true, skip_empty_lines: true, trim: true }
  );

  if (snapshot.database !== database) {
    console.error(`  REFUSED: snapshot is from "${snapshot.database}", connected to "${database}".`);
    await pool.end();
    process.exit(1);
  }

  const reference = snapshot.reference;
  const client = await pool.connect();

  try {
    const { rows: liveRows } = await client.query(
      `SELECT part_id, quantity FROM parts WHERE part_id = ANY($1::int[])`,
      [snapshot.parts.map((p) => p.part_id)]
    );
    const result = reconcileCounts({
      rows,
      snapshot: snapshot.parts,
      live: new Map(liveRows.map((r) => [r.part_id, r.quantity])),
    });

    const planned = result.toPost.filter((p) => !excluded.has(p.part_id));

    if (result.rejected.length && !hasFlag('--allow-rejected')) {
      console.error(`  REFUSED: ${result.rejected.length} unusable row(s) in the CSV.`);
      console.error('  Run reconcile-count.js to see them, fix the CSV, then post.');
      console.error('  (--allow-rejected posts the good rows and leaves the bad ones.)');
      process.exitCode = 1;
      return;
    }

    const { rows: existing } = await client.query(
      `SELECT COUNT(*)::int AS n FROM transactions
        WHERE reference_number = $1 AND type = 'count_adjustment'`,
      [reference]
    );
    if (existing[0].n > 0 && !hasFlag('--repost')) {
      console.error(`  REFUSED: ${existing[0].n} adjustment(s) already posted for ${reference}.`);
      console.error('  This count has been posted. Nothing was written.');
      console.error('  (--repost overrides this, but check the existing batch first:');
      console.error(`   SELECT * FROM transactions WHERE reference_number = '${reference}';)`);
      process.exitCode = 1;
      return;
    }

    console.log(`  reference        ${reference}`);
    console.log(`  to post          ${planned.length} adjustments`);
    if (excluded.size) console.log(`  excluded         ${[...excluded].join(', ')}`);
    console.log(`  net effect       ${planned.reduce((s, p) => s + p.variance, 0)} units, ` +
      `${money(planned.reduce((s, p) => s + p.variance_value, 0))}`);
    console.log('');

    if (!hasFlag('--confirm')) {
      console.log('  DRY RUN - nothing written. Add --confirm to post.');
      console.log('');
      for (const p of planned.slice(0, 15)) {
        console.log(`    ${p.part_number}  ${p.expected} -> ${p.counted}  (${p.variance > 0 ? '+' : ''}${p.variance})`);
      }
      if (planned.length > 15) console.log(`    ... and ${planned.length - 15} more`);
      console.log('');
      return;
    }

    if (planned.length === 0) {
      console.log('  Nothing to post.');
      return;
    }

    await client.query('BEGIN');

    let posted = 0;
    const skipped = [];

    for (const p of planned) {
      // Lock the row and re-check: if it moved since we read live quantities,
      // someone transacted this part just now and the count is already stale.
      const { rows: locked } = await client.query(
        `SELECT quantity FROM parts WHERE part_id = $1 FOR UPDATE`,
        [p.part_id]
      );
      if (locked.length === 0) {
        skipped.push(`${p.part_number}: part no longer exists`);
        continue;
      }
      if (locked[0].quantity !== p.expected) {
        skipped.push(
          `${p.part_number}: quantity moved to ${locked[0].quantity} (sheet said ${p.expected}) - not posted`
        );
        continue;
      }

      await client.query(
        `INSERT INTO transactions (part_id, type, quantity, user_id, notes, reference_number)
         VALUES ($1, 'count_adjustment', $2, $3, $4, $5)`,
        [
          p.part_id,
          p.variance,
          userId,
          `Physical count ${reference}: book ${p.expected}, counted ${p.counted} at ${p.location || 'no location'}`,
          reference,
        ]
      );

      await client.query(`UPDATE parts SET quantity = $1, updated_at = NOW() WHERE part_id = $2`, [
        p.counted,
        p.part_id,
      ]);

      posted++;
    }

    await client.query('COMMIT');

    console.log(`  POSTED           ${posted} adjustments as ${reference}`);
    if (skipped.length) {
      console.log(`  skipped          ${skipped.length} (moved while posting):`);
      for (const s of skipped) console.log(`    ${s}`);
    }
    console.log('');
    console.log('  To review this batch later:');
    console.log(`    SELECT * FROM transactions WHERE reference_number = '${reference}';`);
    console.log('');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('  FAILED - rolled back, nothing was written.');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
