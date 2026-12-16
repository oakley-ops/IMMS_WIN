// Shared SQL fragments and display rule for "who did this transaction".
// Callers must alias transactions as `t`.
const PERFORMED_BY_COLUMNS =
  't.technician_id, tech.name AS technician_name, u.username AS performed_by_username, t.reference_number AS performed_by_reference';

// transactions.user_id is VARCHAR in the live schema, so compare as text.
const PERFORMED_BY_JOINS = `LEFT JOIN technicians tech ON tech.technician_id = t.technician_id
      LEFT JOIN users u ON u.user_id::text = t.user_id::text`;

function performedBy(row) {
  if (row.technician_name) return row.technician_name;
  if (row.performed_by_username) return row.performed_by_username;
  const ref = row.performed_by_reference;
  if (typeof ref === 'string' && ref.startsWith('MC-')) return `Maintenance call ${ref}`;
  return null;
}

function withPerformedBy(rows) {
  return rows.map((row) => ({ ...row, performed_by: performedBy(row) }));
}

module.exports = { PERFORMED_BY_COLUMNS, PERFORMED_BY_JOINS, performedBy, withPerformedBy };
