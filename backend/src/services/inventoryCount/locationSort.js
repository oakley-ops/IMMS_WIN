// Parses the bin-location names used on the shop floor (e.g. "D1I4") so count
// sheets can be ordered into a walking path instead of by part number.
//
// Observed forms, in order of how common they are in the data:
//   D1I4   bank D, unit 1, column I, row 4   (the large majority)
//   D1I12  same, two-digit row
//   A2FLR  the floor of unit A2, no column/row
//   E2     a whole unit with no finer position
//   D      a whole bank
// Anything else (free text like "Silk Screen", "D3D1  & D3C2") is returned with
// parsed:false so callers can route it to a hand-ordered sheet rather than
// guessing at a position.

const BANK_UNIT_COL_ROW = /^([A-Za-z])(\d)([A-Za-z])(\d{1,2})$/;
const BANK_UNIT_FLOOR = /^([A-Za-z])(\d)(?:FLR|FLOOR)$/i;
const BANK_UNIT = /^([A-Za-z])(\d)$/;
const BANK_ONLY = /^([A-Za-z])$/;

function unparsed(raw) {
  return { raw, bank: null, unit: null, column: null, row: null, floor: false, parsed: false };
}

function parseLocation(name) {
  if (name === null || name === undefined) return unparsed('');
  const raw = String(name);
  const trimmed = raw.trim();
  if (trimmed === '') return unparsed(raw);

  let m = trimmed.match(BANK_UNIT_COL_ROW);
  if (m) {
    return {
      raw,
      bank: m[1].toUpperCase(),
      unit: Number(m[2]),
      column: m[3].toUpperCase(),
      row: Number(m[4]),
      floor: false,
      parsed: true,
    };
  }

  m = trimmed.match(BANK_UNIT_FLOOR);
  if (m) {
    return {
      raw,
      bank: m[1].toUpperCase(),
      unit: Number(m[2]),
      column: null,
      row: null,
      floor: true,
      parsed: true,
    };
  }

  m = trimmed.match(BANK_UNIT);
  if (m) {
    return {
      raw,
      bank: m[1].toUpperCase(),
      unit: Number(m[2]),
      column: null,
      row: null,
      floor: false,
      parsed: true,
    };
  }

  m = trimmed.match(BANK_ONLY);
  if (m) {
    return {
      raw,
      bank: m[1].toUpperCase(),
      unit: null,
      column: null,
      row: null,
      floor: false,
      parsed: true,
    };
  }

  return unparsed(raw);
}

// Within one unit a counter works top-down through the shelf positions and
// finishes at the floor, so: whole-unit entry, then columns/rows, then floor.
function withinUnitTier(loc) {
  if (loc.floor) return 2;
  if (loc.column !== null) return 1;
  return 0;
}

function compareParsed(a, b) {
  if (a.bank !== b.bank) return a.bank < b.bank ? -1 : 1;

  // A bank-only location ("D") comes before any unit inside that bank.
  const aUnit = a.unit === null ? -1 : a.unit;
  const bUnit = b.unit === null ? -1 : b.unit;
  if (aUnit !== bUnit) return aUnit - bUnit;

  const aTier = withinUnitTier(a);
  const bTier = withinUnitTier(b);
  if (aTier !== bTier) return aTier - bTier;

  if (a.column !== b.column) {
    if (a.column === null) return -1;
    if (b.column === null) return 1;
    return a.column < b.column ? -1 : 1;
  }

  const aRow = a.row === null ? -1 : a.row;
  const bRow = b.row === null ? -1 : b.row;
  return aRow - bRow;
}

function compareLocations(a, b) {
  // Unparsed free-text locations can't be placed on a walk, so they go last.
  if (a.parsed !== b.parsed) return a.parsed ? -1 : 1;
  if (!a.parsed) return a.raw.localeCompare(b.raw);
  return compareParsed(a, b);
}

function sortLocationNames(names) {
  return [...names]
    .map((name) => parseLocation(name))
    .sort(compareLocations)
    .map((loc) => loc.raw);
}

module.exports = { parseLocation, compareLocations, sortLocationNames };
