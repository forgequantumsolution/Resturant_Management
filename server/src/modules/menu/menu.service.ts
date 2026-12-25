import { Types } from 'mongoose';
import { round2 } from '../../core/validate';
import { Ingredient, Stock } from '../inventory/inventory.model';
import { convert, type Unit } from '../inventory/units';
import { MenuItem } from './menu.model';

type RecipeLine = { ingredient: unknown; quantity: number; unit: string };
interface ItemLike { _id?: unknown; price: number; recipe?: RecipeLine[]; isCombo?: boolean; comboItems?: { item: unknown; quantity: number }[] }

/**
 * Expands a menu item (incl. combos) into stock-unit ingredient requirements per 1 portion.
 * Returned map: ingredientId -> quantity in ingredient stock unit.
 */
export async function requirementsFor(item: ItemLike, multiplier = 1, acc = new Map<string, number>(), depth = 0): Promise<Map<string, number>> {
  if (depth > 3) return acc; // guard against circular combos
  if (item.isCombo && item.comboItems?.length) {
    const children = await MenuItem.find({ _id: { $in: item.comboItems.map((c) => c.item) } }).lean();
    for (const c of item.comboItems) {
      const child = children.find((x) => String(x._id) === String(c.item));
      if (child) await requirementsFor(child as ItemLike, multiplier * c.quantity, acc, depth + 1);
    }
    return acc;
  }
  if (!item.recipe?.length) return acc;
  const ings = await Ingredient.find({ _id: { $in: item.recipe.map((r) => r.ingredient) } }).select('unit').lean();
  for (const line of item.recipe) {
    const ing = ings.find((i) => String(i._id) === String(line.ingredient));
    if (!ing) continue;
    const q = convert(line.quantity, line.unit as Unit, ing.unit as Unit) * multiplier;
    acc.set(String(ing._id), (acc.get(String(ing._id)) ?? 0) + q);
  }
  return acc;
}

/** Food cost per portion using branch weighted-average cost when available, else last purchase cost. */
export async function costing(item: ItemLike, branchId?: string) {
  const req = await requirementsFor(item);
  const ids = [...req.keys()].map((i) => new Types.ObjectId(i));
  const [ings, stocks] = await Promise.all([
    Ingredient.find({ _id: { $in: ids } }).select('name unit costPerUnit').lean(),
    branchId ? Stock.find({ branch: branchId, ingredient: { $in: ids } }).select('ingredient avgCost quantity').lean() : Promise.resolve([]),
  ]);
  const lines = ings.map((i) => {
    const s = stocks.find((x) => String(x.ingredient) === String(i._id));
    const unitCost = s?.avgCost || i.costPerUnit;
    const quantity = req.get(String(i._id)) ?? 0;
    return { ingredient: i._id, name: i.name, unit: i.unit, quantity: round2(quantity * 1000) / 1000, unitCost, cost: round2(quantity * unitCost), available: s?.quantity ?? 0 };
  });
  const foodCost = round2(lines.reduce((a, l) => a + l.cost, 0));
  const margin = round2(item.price - foodCost);
  return { lines, foodCost, margin, marginPercent: item.price ? round2((margin / item.price) * 100) : 0, foodCostPercent: item.price ? round2((foodCost / item.price) * 100) : 0 };
}

/** Whether an item is orderable in a branch right now (active, branch override, schedule). */
interface Availability { isActive?: boolean | null; branchOverrides?: { branch?: unknown; isAvailable?: boolean | null; price?: number | null }[]; schedule?: { days?: number[]; from?: string | null; to?: string | null } | null }
export function isAvailable(item: Availability, branchId: string, at = new Date()) {
  if (!item.isActive) return false;
  const o = item.branchOverrides?.find((b) => String(b.branch) === branchId);
  if (o && o.isAvailable === false) return false;
  const s = item.schedule;
  if (s?.days?.length && !s.days.includes(at.getDay())) return false;
  if (s?.from && s?.to) {
    const hm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
    if (hm < s.from || hm > s.to) return false;
  }
  return true;
}

export function branchPrice(item: Availability & { price: number }, branchId: string) {
  const o = item.branchOverrides?.find((b) => String(b.branch) === branchId);
  return o?.price ?? item.price;
}
