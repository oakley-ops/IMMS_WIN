#!/usr/bin/env node
//
// Generates a blind physical count sheet set.
//
//   node scripts/inventory-count/generate-count-sheets.js [--db <name>] [--out <dir>]
//
// Writes three files into the output directory (default: backend/count-sheets/):
//
//   count-sheet-<ref>.pdf     what you print and carry - ordered into a walking
//                             path, with an empty box per part and NO expected
//                             quantity anywhere on it
//   count-sheet-<ref>.csv     the same rows in the same order, with a blank
//                             counted_qty column to type your numbers into
//   snapshot-<ref>.json       the expected quantities frozen at this moment,
//                             which reconciliation compares against later
//
// The count is blind on purpose: a sheet showing "7" makes a counter find 7.
// The expected numbers live only in the snapshot, which you never print.

const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { createPool, announce } = require('./db');
const { parseLocation, compareLocations } = require('../../src/services/inventoryCount/locationSort');

const PARTS_QUERY = `
  SELECT p.part_id,
         COALESCE(NULLIF(TRIM(p.manufacturer_part_number), ''), '(no part number)') AS part_number,
         COALESCE(NULLIF(TRIM(p.name), ''), '(unnamed)') AS name,
         COALESCE(NULLIF(TRIM(l.name), ''), '') AS location,
         p.quantity AS expected_qty,
         COALESCE(p.unit_cost, 0) AS unit_cost
  FROM parts p
  LEFT JOIN part_locations l ON l.location_id = p.location_id
  WHERE p.status = 'active'
`;

function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i !== -1 ? process.argv[i + 1] : fallback;
}

function countReference(now) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
}

// Three groups, because they are three different jobs on the day:
//   walk    a route through the cabinets
//   odd     locations that don't parse into a position - placed by hand
//   hunt    parts with no location at all - a search, not a walk
function groupParts(parts) {
  const walk = [];
  const odd = [];
  const hunt = [];

  for (const part of parts) {
    if (part.location === '') {
      hunt.push(part);
      continue;
    }
    const loc = parseLocation(part.location);
    if (loc.parsed) {
      walk.push({ ...part, _loc: loc });
    } else {
      odd.push({ ...part, _loc: loc });
    }
  }

  walk.sort((a, b) => compareLocations(a._loc, b._loc) || a.part_number.localeCompare(b.part_number));
  odd.sort((a, b) => a.location.localeCompare(b.location));
  hunt.sort((a, b) => a.part_number.localeCompare(b.part_number));

  return { walk, odd, hunt };
}

function csvCell(value) {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function writeCsv(file, ordered) {
  const header = ['part_id', 'part_number', 'name', 'location', 'counted_qty'];
  const lines = [header.join(',')];

  for (const part of ordered) {
    lines.push(
      [
        part.part_id,
        csvCell(part.part_number),
        csvCell(part.name),
        csvCell(part.location || '(no location)'),
        '', // you fill this in
      ].join(',')
    );
  }

  // BOM so Excel opens it as UTF-8; CRLF so it looks native on Windows.
  fs.writeFileSync(file, '﻿' + lines.join('\r\n') + '\r\n', 'utf8');
}

const COLUMNS = [
  { key: 'location', label: 'LOCATION', x: 40, width: 70 },
  { key: 'part_number', label: 'PART NUMBER', x: 115, width: 130 },
  { key: 'name', label: 'DESCRIPTION', x: 250, width: 190 },
  { key: 'count', label: 'COUNT', x: 450, width: 55 },
  { key: 'notes', label: 'NOTES', x: 510, width: 65 },
];

function drawHeader(doc, title, subtitle) {
  doc.font('Helvetica-Bold').fontSize(13).text(title, 40, 35);
  doc.font('Helvetica').fontSize(8).fillColor('#555').text(subtitle, 40, 52);
  doc.fillColor('#000');

  const y = 70;
  doc.font('Helvetica-Bold').fontSize(8);
  for (const col of COLUMNS) {
    doc.text(col.label, col.x, y, { width: col.width });
  }
  doc.moveTo(40, y + 12).lineTo(575, y + 12).lineWidth(1).stroke();
  return y + 18;
}

function drawRow(doc, part, y) {
  const rowHeight = 22;
  doc.font('Helvetica').fontSize(8);

  doc.text(part.location || '-', COLUMNS[0].x, y + 6, {
    width: COLUMNS[0].width,
    ellipsis: true,
    lineBreak: false,
  });
  doc.text(part.part_number, COLUMNS[1].x, y + 6, {
    width: COLUMNS[1].width,
    ellipsis: true,
    lineBreak: false,
  });
  doc.text(part.name, COLUMNS[2].x, y + 6, {
    width: COLUMNS[2].width,
    ellipsis: true,
    lineBreak: false,
  });

  // The empty count box - the whole point of a blind sheet.
  doc.rect(COLUMNS[3].x, y + 2, 48, rowHeight - 6).lineWidth(0.8).stroke();

  doc.moveTo(40, y + rowHeight).lineTo(575, y + rowHeight).lineWidth(0.2)
    .strokeColor('#bbbbbb').stroke().strokeColor('#000000');

  return y + rowHeight;
}

function sectionLabel(doc, text, y) {
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
  doc.text(text, 40, y + 4);
  return y + 18;
}

function writePdf(file, groups, ref, generatedAt) {
  const doc = new PDFDocument({ size: 'LETTER', margin: 0, bufferPages: true });
  doc.pipe(fs.createWriteStream(file));

  const subtitle =
    `Count ${ref}   generated ${generatedAt.toLocaleString()}   ` +
    `BLIND COUNT - write what you actually find`;

  const PAGE_BOTTOM = 730;
  let y = drawHeader(doc, 'Physical Inventory Count', subtitle);
  let currentUnit = null;

  const newPage = (title) => {
    doc.addPage();
    y = drawHeader(doc, title, subtitle);
    currentUnit = null;
  };

  // --- the walk: grouped by bank, a fresh page per bank ---
  let currentBank = null;
  for (const part of groups.walk) {
    const bank = part._loc.bank;
    const unit = `${part._loc.bank}${part._loc.unit ?? ''}`;

    if (bank !== currentBank) {
      if (currentBank !== null) newPage(`Physical Inventory Count - Bank ${bank}`);
      else doc.font('Helvetica').fontSize(8);
      currentBank = bank;
      currentUnit = null;
    }

    if (y > PAGE_BOTTOM) newPage(`Physical Inventory Count - Bank ${bank} (cont.)`);

    if (unit !== currentUnit) {
      if (y > PAGE_BOTTOM - 20) newPage(`Physical Inventory Count - Bank ${bank} (cont.)`);
      y = sectionLabel(doc, `${unit}`, y);
      currentUnit = unit;
    }

    y = drawRow(doc, part, y);
  }

  // --- the oddballs: free-text locations, ordered by name ---
  if (groups.odd.length) {
    newPage('Physical Inventory Count - Other locations');
    y = sectionLabel(doc, `${groups.odd.length} parts in locations that are not a shelf position`, y);
    for (const part of groups.odd) {
      if (y > PAGE_BOTTOM) newPage('Physical Inventory Count - Other locations (cont.)');
      y = drawRow(doc, part, y);
    }
  }

  // --- the hunt: no location recorded at all ---
  if (groups.hunt.length) {
    newPage('Physical Inventory Count - No location on record');
    y = sectionLabel(
      doc,
      `${groups.hunt.length} parts have no location - these are a search, not a walk. ` +
        'Note where you find each one.',
      y
    );
    for (const part of groups.hunt) {
      if (y > PAGE_BOTTOM) newPage('Physical Inventory Count - No location (cont.)');
      y = drawRow(doc, part, y);
    }
  }

  // Page numbers and a sign-off line, added once the page count is known.
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    doc.font('Helvetica').fontSize(7).fillColor('#555');
    doc.text(`Counted by ____________________   Date __________`, 40, 755);
    doc.text(`Page ${i + 1} of ${range.count}`, 470, 755, { width: 105, align: 'right' });
  }

  doc.end();
  return new Promise((resolve) => doc.on('end', resolve));
}

async function main() {
  const { pool, database } = createPool();
  announce('generate-count-sheets', database);

  const outDir = argValue('--out', path.join(__dirname, '..', '..', 'count-sheets'));
  fs.mkdirSync(outDir, { recursive: true });

  const generatedAt = new Date();
  const ref = countReference(generatedAt);

  try {
    const { rows: parts } = await pool.query(PARTS_QUERY);
    const groups = groupParts(parts);
    const ordered = [...groups.walk, ...groups.odd, ...groups.hunt];

    const pdfFile = path.join(outDir, `count-sheet-${ref}.pdf`);
    const csvFile = path.join(outDir, `count-sheet-${ref}.csv`);
    const snapFile = path.join(outDir, `snapshot-${ref}.json`);

    if (fs.existsSync(snapFile)) {
      console.error(`  REFUSED: ${snapFile} already exists.`);
      console.error('  A snapshot is the frozen "expected" for a count in progress.');
      console.error('  Overwriting it would silently rebase your variances onto new numbers.');
      console.error('  Move the existing count-sheet files aside first.');
      process.exitCode = 1;
      return;
    }

    writeCsv(csvFile, ordered);
    await writePdf(pdfFile, groups, ref, generatedAt);

    fs.writeFileSync(
      snapFile,
      JSON.stringify(
        {
          reference: `COUNT-${ref}`,
          generated_at: generatedAt.toISOString(),
          database,
          parts: ordered.map((p) => ({
            part_id: p.part_id,
            part_number: p.part_number,
            name: p.name,
            location: p.location,
            expected_qty: p.expected_qty,
            unit_cost: Number(p.unit_cost),
          })),
        },
        null,
        2
      ),
      'utf8'
    );

    const totalValue = ordered.reduce((sum, p) => sum + p.expected_qty * Number(p.unit_cost), 0);

    console.log(`  on the sheet     ${ordered.length} active parts`);
    console.log(`    walk route     ${groups.walk.length} in shelf positions`);
    console.log(`    other places   ${groups.odd.length} in free-text locations`);
    console.log(`    hunt list      ${groups.hunt.length} with no location on record`);
    console.log('');
    console.log(`  reference        COUNT-${ref}`);
    console.log(`  book value       $${totalValue.toFixed(2)}`);
    console.log('');
    console.log(`  print            ${pdfFile}`);
    console.log(`  type counts into ${csvFile}`);
    console.log(`  frozen expected  ${snapFile}  (do not print, do not edit)`);
    console.log('');
    console.log('  Fill in counted_qty in the CSV. Leave a cell BLANK for anything you');
    console.log('  did not count - a 0 means "counted, the bin was empty".');
    console.log('');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
