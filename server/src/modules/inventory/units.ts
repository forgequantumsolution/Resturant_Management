import { ApiError } from '../../core/http';

export const UNITS = ['kg', 'g', 'l', 'ml', 'pcs', 'pkt', 'dozen', 'box'] as const;
export type Unit = (typeof UNITS)[number];

// Factor to the dimension's base unit (g for mass, ml for volume, pcs for count).
const FACTORS: Record<Unit, { dim: 'mass' | 'volume' | 'count' | 'pack'; f: number }> = {
  kg: { dim: 'mass', f: 1000 }, g: { dim: 'mass', f: 1 },
  l: { dim: 'volume', f: 1000 }, ml: { dim: 'volume', f: 1 },
  pcs: { dim: 'count', f: 1 }, dozen: { dim: 'count', f: 12 },
  pkt: { dim: 'pack', f: 1 }, box: { dim: 'pack', f: 1 },
};

/** Converts `qty` in `from` unit into the ingredient's stock unit (e.g. 250 g -> 0.25 kg). */
export function convert(qty: number, from: Unit, to: Unit): number {
  if (from === to) return qty;
  const a = FACTORS[from], b = FACTORS[to];
  if (!a || !b || a.dim !== b.dim) throw ApiError.badRequest(`Cannot convert ${from} to ${to}`);
  return (qty * a.f) / b.f;
}

export const compatibleUnits = (u: Unit) => UNITS.filter((x) => FACTORS[x].dim === FACTORS[u].dim);
