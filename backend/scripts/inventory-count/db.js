// Shared connection for the inventory-count scripts.
//
// These scripts can post adjustments that change real stock quantities, so the
// database they are pointed at is never implicit: every script prints the
// database name before it does anything, and `--db <name>` overrides the .env
// default (handy for dry-running the whole flow against fiservinventory_dev).
const { Pool } = require('pg');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

function parseDbOverride(argv) {
  const i = argv.indexOf('--db');
  return i !== -1 ? argv[i + 1] : null;
}

function createPool(argv = process.argv) {
  const override = parseDbOverride(argv);
  const database = override || process.env.DB_NAME;

  if (!database) {
    throw new Error('No database: set DB_NAME in backend/.env or pass --db <name>');
  }

  const pool = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    password: process.env.DB_PASSWORD,
    database,
  });

  return { pool, database };
}

function announce(scriptName, database) {
  console.log('');
  console.log(`  ${scriptName}`);
  console.log(`  database: ${database}`);
  console.log('');
}

module.exports = { createPool, announce };
