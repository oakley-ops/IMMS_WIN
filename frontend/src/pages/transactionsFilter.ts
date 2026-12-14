export interface FilterableTransaction {
  part_name?: string | null;
  manufacturer_part_number?: string | null;
  machine_name?: string | null;
  performed_by?: string | null;
  technician_id?: number | null;
}

export interface TransactionFilter {
  searchTerm: string;
  technicianId: number | 'all';
}

export function filterTransactions<T extends FilterableTransaction>(
  rows: T[],
  { searchTerm, technicianId }: TransactionFilter
): T[] {
  const term = searchTerm.toLowerCase();
  return rows.filter((row) => {
    if (technicianId !== 'all' && row.technician_id !== technicianId) return false;
    if (!term) return true;
    return [row.part_name, row.manufacturer_part_number, row.machine_name, row.performed_by].some(
      (value) => value?.toLowerCase().includes(term)
    );
  });
}

export function technicianOptions(
  rows: FilterableTransaction[]
): { technician_id: number; name: string }[] {
  const byId = new Map<number, string>();
  for (const row of rows) {
    if (row.technician_id == null || byId.has(row.technician_id)) continue;
    byId.set(row.technician_id, row.performed_by ?? `Technician ${row.technician_id}`);
  }
  return Array.from(byId, ([technician_id, name]) => ({ technician_id, name })).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}
