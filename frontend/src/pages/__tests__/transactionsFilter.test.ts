import { filterTransactions, technicianOptions } from '../transactionsFilter';

const rows = [
  { part_name: 'Bolt', manufacturer_part_number: 'B-1', machine_name: 'Press', performed_by: 'J. Smith', technician_id: 2 },
  { part_name: 'Nut', manufacturer_part_number: 'N-1', machine_name: 'Lathe', performed_by: 'A. Adams', technician_id: 1 },
  { part_name: 'Gear', manufacturer_part_number: 'G-1', machine_name: 'Press', performed_by: 'J. Smith', technician_id: 2 },
  { part_name: 'Belt', manufacturer_part_number: 'T-1', machine_name: null, performed_by: null, technician_id: null },
];

describe('transactionsFilter', () => {
  test('filters to one technician', () => {
    const out = filterTransactions(rows, { searchTerm: '', technicianId: 2 });
    expect(out.map((r) => r.part_name)).toEqual(['Bolt', 'Gear']);
  });

  test('all keeps every row', () => {
    expect(filterTransactions(rows, { searchTerm: '', technicianId: 'all' })).toHaveLength(4);
  });

  test('search also matches who did it', () => {
    const out = filterTransactions(rows, { searchTerm: 'smith', technicianId: 'all' });
    expect(out.map((r) => r.part_name)).toEqual(['Bolt', 'Gear']);
  });

  test('technician options are distinct and sorted', () => {
    expect(technicianOptions(rows)).toEqual([
      { technician_id: 1, name: 'A. Adams' },
      { technician_id: 2, name: 'J. Smith' },
    ]);
  });
});
