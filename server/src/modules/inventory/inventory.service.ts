import type { ClientSession } from 'mongoose';
import { Types } from 'mongoose';
import { ApiError } from '../../core/http';
import { round2, round3 } from '../../core/validate';
import { emitToBranch } from '../../core/socket';
import { nextNumber } from '../common/counter.model';
import { notify } from '../notifications/notification.service';
import { nextInternalCode } from './barcode';
import { Ingredient, Stock, StockAudit, StockBatch, StockMovement, type MovementType } from './inventory.model';

export interface MovementInput {
  restaurant: string;
  branch: string;
  ingredient: string;
  type: MovementType;
  /** Signed quantity in the ingredient's stock unit. */
  quantity: number;
  unitCost?: number;
  refType?: string;
  refId?: unknown;
  refNumber?: string;
  batchNo?: string;
  expiryDate?: Date;
  reason?: string;
  user?: string;
  allowNegative?: boolean;
}

/**
 * The only way stock quantities change. Atomically updates the branch stock position,
 * maintains weighted-average cost, keeps batches in sync and records an immutable ledger entry.
 * Must run inside a transaction so concurrent orders cannot oversell (business rule 14).
 */
export async function applyMovement(m: MovementInput, session: ClientSession) {
  const qty = round3(m.quantity);
  if (qty === 0) return null;
  const ingredient = await Ingredient.findById(m.ingredient).session(session).lean();
  if (!ingredient) throw ApiError.badRequest('Unknown ingredient');

  let stock = await Stock.findOne({ branch: m.branch, ingredient: m.ingredient }).session(session);
  if (!stock) {
    stock = new Stock({
      restaurant: m.restaurant, branch: m.branch, ingredient: m.ingredient, quantity: 0, avgCost: ingredient.costPerUnit,
      minLevel: ingredient.defaultMinLevel, reorderLevel: ingredient.defaultReorderLevel, maxLevel: ingredient.defaultMaxLevel,
    });
  }

  const newQty = round3(stock.quantity + qty);
  if (qty < 0 && newQty < 0 && !m.allowNegative) {
    throw ApiError.conflict(`Insufficient stock for ${ingredient.name}: available ${round3(stock.quantity)} ${ingredient.unit}, required ${-qty}`, {
      code: 'STOCK_SHORTAGE', ingredient: ingredient.name, available: stock.quantity, required: -qty,
    });
  }

  // Weighted average cost only changes on priced inbound movements.
  let unitCost = m.unitCost ?? stock.avgCost;
  if (qty > 0 && m.unitCost !== undefined && ['PURCHASE', 'OPENING', 'TRANSFER_IN'].includes(m.type)) {
    const base = Math.max(stock.quantity, 0);
    stock.avgCost = round2((base * stock.avgCost + qty * m.unitCost) / (base + qty));
  } else {
    unitCost = stock.avgCost;
  }

  stock.quantity = newQty;
  stock.lastMovementAt = new Date();
  await stock.save({ session });

  if (qty > 0 && m.batchNo) {
    await new StockBatch({ branch: m.branch, ingredient: m.ingredient, batchNo: m.batchNo, barcode: await nextInternalCode('batch', session), receivedQty: qty, remainingQty: qty, unitCost, expiryDate: m.expiryDate, grn: m.refType === 'GRN' ? m.refId : undefined }).save({ session });
  } else if (qty < 0) {
    await consumeBatches(m.branch, m.ingredient, -qty, session);
  }

  const movement = await new StockMovement({
    restaurant: m.restaurant, branch: m.branch, ingredient: m.ingredient, type: m.type,
    quantity: qty, unitCost, value: round2(qty * unitCost), balanceAfter: newQty,
    refType: m.refType, refId: m.refId, refNumber: m.refNumber, batchNo: m.batchNo, reason: m.reason, user: m.user,
  }).save({ session });
  return { stock, movement, ingredient };
}

/** First-expiry-first-out batch depletion. Batches are informational; the stock position is authoritative. */
async function consumeBatches(branch: string, ingredient: string, qty: number, session: ClientSession) {
  let left = qty;
  const batches = await StockBatch.find({ branch, ingredient, remainingQty: { $gt: 0 } })
    .sort({ expiryDate: 1, receivedAt: 1 }).session(session);
  for (const b of batches) {
    if (left <= 0) break;
    const take = Math.min(b.remainingQty, left);
    b.remainingQty = round3(b.remainingQty - take);
    left = round3(left - take);
    await b.save({ session });
  }
}

/** Emits low-stock alerts after a commit. Call with the branch and touched ingredient ids. */
export async function checkLowStock(restaurant: string, branch: string, ingredientIds: string[]) {
  if (!ingredientIds.length) return;
  const lows = await Stock.find({
    branch, ingredient: { $in: ingredientIds.map((i) => new Types.ObjectId(i)) },
    $expr: { $lte: ['$quantity', '$reorderLevel'] },
  }).populate('ingredient', 'name unit').lean();
  for (const s of lows) {
    const ing = s.ingredient as unknown as { _id: string; name: string; unit: string };
    const out = s.quantity <= 0;
    await notify({
      restaurant, branch, module: 'inventory', type: out ? 'danger' : 'warning',
      title: out ? `${ing.name} is out of stock` : `${ing.name} is running low`,
      message: `Available ${round3(s.quantity)} ${ing.unit} (reorder level ${s.reorderLevel})`,
      link: '/inventory', dedupeKey: `low:${branch}:${ing._id}:${out ? 'out' : 'low'}`,
    });
    emitToBranch(branch, 'stock:low', { ingredient: ing.name, quantity: s.quantity });
  }
}

interface Actor { restaurant: string; branch: string; user: string }

/** Manual adjustment to a counted quantity, wastage, damage, or opening stock. */
export async function manualMovement(
  a: Actor,
  input: { ingredient: string; type: 'OPENING' | 'ADJUSTMENT' | 'WASTAGE' | 'DAMAGE' | 'EXPIRED'; quantity: number; unitCost?: number; reason?: string; batchNo?: string; expiryDate?: Date },
  session: ClientSession,
) {
  const outbound = ['WASTAGE', 'DAMAGE', 'EXPIRED'].includes(input.type);
  const quantity = outbound ? -Math.abs(input.quantity) : input.quantity;
  const ref = await nextNumber(`ADJ:${a.branch}`, 'ADJ', session);
  return applyMovement({
    restaurant: a.restaurant, branch: a.branch, ingredient: input.ingredient, type: input.type, quantity,
    unitCost: input.type === 'OPENING' ? input.unitCost : undefined, reason: input.reason, user: a.user,
    batchNo: input.batchNo, expiryDate: input.expiryDate, refType: 'ADJUSTMENT', refNumber: ref,
  }, session);
}

export async function transferStock(
  a: Actor,
  input: { toBranch: string; items: { ingredient: string; quantity: number }[]; notes?: string },
  session: ClientSession,
) {
  if (input.toBranch === a.branch) throw ApiError.badRequest('Source and destination branch must differ');
  const ref = await nextNumber(`TRF:${a.restaurant}`, 'TRF', session);
  for (const it of input.items) {
    const out = await applyMovement({ restaurant: a.restaurant, branch: a.branch, ingredient: it.ingredient, type: 'TRANSFER_OUT', quantity: -it.quantity, refType: 'TRANSFER', refNumber: ref, reason: input.notes, user: a.user }, session);
    await applyMovement({ restaurant: a.restaurant, branch: input.toBranch, ingredient: it.ingredient, type: 'TRANSFER_IN', quantity: it.quantity, unitCost: out?.movement.unitCost, refType: 'TRANSFER', refNumber: ref, reason: input.notes, user: a.user }, session);
  }
  return { reference: ref };
}

/** Physical stock count: records variances and posts AUDIT movements so the system matches the shelf. */
export async function reconcile(a: Actor, counts: { ingredient: string; countedQty: number }[], notes: string | undefined, session: ClientSession) {
  const number = await nextNumber(`AUD:${a.branch}`, 'AUD', session);
  const lines = [];
  let total = 0;
  for (const c of counts) {
    const ing = await Ingredient.findById(c.ingredient).session(session).lean();
    if (!ing) continue;
    const stock = await Stock.findOne({ branch: a.branch, ingredient: c.ingredient }).session(session).lean();
    const systemQty = stock?.quantity ?? 0;
    const variance = round3(c.countedQty - systemQty);
    const varianceValue = round2(variance * (stock?.avgCost ?? ing.costPerUnit));
    total += varianceValue;
    lines.push({ ingredient: ing._id, name: ing.name, unit: ing.unit, systemQty, countedQty: c.countedQty, variance, varianceValue });
    if (variance !== 0) {
      await applyMovement({ restaurant: a.restaurant, branch: a.branch, ingredient: c.ingredient, type: 'AUDIT', quantity: variance, refType: 'AUDIT', refNumber: number, reason: notes ?? 'Physical stock audit', user: a.user, allowNegative: true }, session);
    }
  }
  const [doc] = await StockAudit.create([{ restaurant: a.restaurant, branch: a.branch, number, notes, lines, totalVarianceValue: round2(total), user: a.user }], { session });
  return doc;
}

/** Resolves a scanned code to an ingredient pack, an SKU or a batch label, with the branch stock picture. */
export async function resolveScan(restaurant: string, branch: string, raw: string) {
  const code = raw.trim().toUpperCase();
  let kind: 'pack' | 'sku' | 'batch' = 'pack';
  let packQty = 1;
  let label: string | undefined;
  let batch = null as null | Record<string, unknown>;
  let ing = await Ingredient.findOne({ restaurant, 'barcodes.code': code }).lean();
  if (ing) {
    const bc = ing.barcodes?.find((b) => b.code === code);
    packQty = bc?.packQty ?? 1;
    label = bc?.label ?? undefined;
  } else {
    ing = await Ingredient.findOne({ restaurant, sku: code }).lean();
    if (ing) kind = 'sku';
    else {
      const b = await StockBatch.findOne({ barcode: code, branch }).lean();
      if (!b) return null;
      ing = await Ingredient.findOne({ _id: b.ingredient, restaurant }).lean();
      if (!ing) return null;
      kind = 'batch';
      batch = b as unknown as Record<string, unknown>;
      packQty = b.remainingQty;
    }
  }
  const stock = await Stock.findOne({ branch, ingredient: ing._id }).lean();
  const quantity = stock?.quantity ?? 0;
  const reorderLevel = stock?.reorderLevel ?? ing.defaultReorderLevel ?? 0;
  const maxLevel = stock?.maxLevel ?? ing.defaultMaxLevel ?? 0;
  const status = quantity <= 0 ? 'OUT' : quantity <= reorderLevel ? 'LOW' : maxLevel > 0 && quantity > maxLevel ? 'OVER' : 'OK';
  const [batches, movements] = await Promise.all([
    StockBatch.find({ branch, ingredient: ing._id, remainingQty: { $gt: 0 } }).sort({ expiryDate: 1 }).limit(10).lean(),
    StockMovement.find({ branch, ingredient: ing._id }).sort({ createdAt: -1 }).limit(6).populate('user', 'name').lean(),
  ]);
  return {
    code, kind, packQty, label, batch,
    ingredient: { _id: ing._id, name: ing.name, sku: ing.sku, category: ing.category, unit: ing.unit, costPerUnit: ing.costPerUnit, isPerishable: ing.isPerishable, shelfLifeDays: ing.shelfLifeDays, preferredSupplier: ing.preferredSupplier, barcodes: ing.barcodes ?? [] },
    stock: { quantity, avgCost: stock?.avgCost ?? ing.costPerUnit, minLevel: stock?.minLevel ?? ing.defaultMinLevel ?? 0, reorderLevel, maxLevel, status, value: round2(Math.max(quantity, 0) * (stock?.avgCost ?? ing.costPerUnit)) },
    batches, movements,
  };
}

/** Links a scanned product barcode to an ingredient, or generates an internal one when no code is given. */
export async function addBarcode(restaurant: string, ingredientId: string, input: { code?: string; packQty: number; label?: string }) {
  const ing = await Ingredient.findOne({ _id: ingredientId, restaurant });
  if (!ing) throw ApiError.notFound('Ingredient');
  const code = input.code ? input.code.trim().toUpperCase() : await nextInternalCode('pack');
  const owner = await Ingredient.findOne({ restaurant, 'barcodes.code': code }).select('name').lean();
  if (owner) throw ApiError.conflict(`Barcode ${code} is already linked to ${owner.name}`);
  if (await StockBatch.exists({ barcode: code })) throw ApiError.conflict(`Barcode ${code} is a batch label`);
  ing.barcodes.push({ code, packQty: input.packQty, label: input.label, isInternal: !input.code });
  await ing.save();
  return ing;
}

export async function removeBarcode(restaurant: string, ingredientId: string, code: string) {
  const ing = await Ingredient.findOneAndUpdate({ _id: ingredientId, restaurant }, { $pull: { barcodes: { code: code.toUpperCase() } } }, { returnDocument: 'after' });
  if (!ing) throw ApiError.notFound('Ingredient');
  return ing;
}

/** Gives older batches (received before lot labels existed) a label code on first print. */
export async function ensureBatchBarcode(branch: string, batchId: string) {
  const b = await StockBatch.findOne({ _id: batchId, branch });
  if (!b) throw ApiError.notFound('Batch');
  if (!b.barcode) { b.barcode = await nextInternalCode('batch'); await b.save(); }
  return StockBatch.findById(b._id).populate('ingredient', 'name unit').lean();
}
