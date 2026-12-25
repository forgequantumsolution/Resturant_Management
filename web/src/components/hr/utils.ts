/** Removes '' / undefined / null values (recursively for plain objects) so optional server fields validate. */
export function clean<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === '' || v === undefined || v === null || (typeof v === 'number' && Number.isNaN(v))) continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      const inner = clean(v as Record<string, unknown>);
      if (Object.keys(inner).length) out[k] = inner;
      continue;
    }
    out[k] = v;
  }
  return out as Partial<T>;
}

export const fullName = (e?: { firstName?: string; lastName?: string } | null) => (e ? `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() : '—');
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const hours = (min?: number | null) => (min ? `${(min / 60).toFixed(1)}h` : '—');

export function monthOffset(offset: number, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth() + offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

export interface EmployeeLite { _id: string; employeeId: string; firstName: string; lastName?: string; designation: string; status?: string; weeklyOff?: number; defaultShift?: { _id: string; name: string; color?: string } | string }
