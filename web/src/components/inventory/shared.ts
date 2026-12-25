'use client';
import { useApi } from '@/hooks/use-list';
import type { Ingredient, Supplier } from '@/lib/types';

export const UNITS = ['kg', 'g', 'l', 'ml', 'pcs', 'pkt', 'dozen', 'box'] as const;
const DIM: Record<string, string> = { kg: 'm', g: 'm', l: 'v', ml: 'v', pcs: 'c', dozen: 'c', pkt: 'p', box: 'p' };
export const compatibleUnits = (u: string) => UNITS.filter((x) => DIM[x] === DIM[u]);

export function useIngredients(enabled = true) {
  return useApi<Ingredient[]>(['/ingredients', 'all'], '/ingredients', { limit: 200, sort: 'name' }, { enabled });
}

/** Redux list-view keys shared by the inventory page header and each tab's list. */
export const INV_VIEW = { stock: 'inventory.stock', ledger: 'inventory.ledger', batches: 'inventory.batches', ingredients: 'inventory.ingredients' } as const;
export function useSuppliers() {
  return useApi<Supplier[]>(['/suppliers', 'all'], '/suppliers', { limit: 200, sort: 'name', isActive: true });
}
