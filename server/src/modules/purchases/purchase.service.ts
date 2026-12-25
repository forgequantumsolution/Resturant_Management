import type { ClientSession } from 'mongoose';
import { ApiError } from '../../core/http';
import { round2, round3 } from '../../core/validate';
import { nextNumber } from '../common/counter.model';
import { Ingredient } from '../inventory/inventory.model';
import { applyMovement } from '../inventory/inventory.service';
import { Supplier, SupplierPayment } from '../suppliers/supplier.model';
import { GoodsReceivedNote, PurchaseOrder, PurchaseReturn } from './purchase.model';

interface Actor { restaurant: string; branch: string; user: string }
type POItemInput = { ingredient: string; quantity: number; unitPrice: number; taxRate?: number };

export async function buildItems(items: POItemInput[]) {
  const ings = await Ingredient.find({ _id: { $in: items.map((i) => i.ingredient) } }).select('name unit').lean();
  let subtotal = 0, taxTotal = 0;
  const lines = items.map((i) => {
    const ing = ings.find((x) => String(x._id) === i.ingredient);
    if (!ing) throw ApiError.badRequest('Unknown ingredient in purchase order');
    const net = round2(i.quantity * i.unitPrice);
    const tax = round2((net * (i.taxRate ?? 0)) / 100);
    subtotal += net; taxTotal += tax;
    return { ...i, name: ing.name, unit: ing.unit, total: round2(net + tax) };
  });
  return { items: lines, subtotal: round2(subtotal), taxTotal: round2(taxTotal), grandTotal: round2(subtotal + taxTotal) };
}

/** Allowed workflow transitions: Request → Approval → Order → Receive → Close. */
const TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['ORDERED', 'CANCELLED'],
  REJECTED: ['DRAFT'],
  ORDERED: ['CANCELLED'],
  PARTIALLY_RECEIVED: ['CLOSED'],
  RECEIVED: ['CLOSED'],
};

export async function transition(poId: string, a: Actor, to: string, note?: string) {
  const po = await PurchaseOrder.findOne({ _id: poId, branch: a.branch });
  if (!po) throw ApiError.notFound('Purchase order');
  if (!TRANSITIONS[po.status]?.includes(to)) throw ApiError.badRequest(`Cannot move purchase order from ${po.status} to ${to}`);
  po.status = to as never;
  if (to === 'APPROVED') { po.approvedBy = a.user as never; po.approvedAt = new Date(); }
  if (to === 'REJECTED') po.rejectionReason = note;
  po.timeline.push({ status: to, at: new Date(), by: a.user as never, note });
  await po.save();
  return po;
}

interface GRNInput {
  items: { ingredient: string; receivedQty: number; acceptedQty: number; batchNo?: string; expiryDate?: Date; qcNotes?: string }[];
  notes?: string;
}

/** Goods receipt with quality check: accepted quantities enter inventory, PO progress & costs update atomically. */
export async function receiveGoods(poId: string, a: Actor, input: GRNInput, session: ClientSession) {
  const po = await PurchaseOrder.findOne({ _id: poId, branch: a.branch }).session(session);
  if (!po) throw ApiError.notFound('Purchase order');
  if (!['ORDERED', 'PARTIALLY_RECEIVED'].includes(po.status)) throw ApiError.badRequest('Only ordered purchase orders can be received');

  const number = await nextNumber(`GRN:${a.branch}`, 'GRN', session);
  const lines = [];
  let totalValue = 0;
  let anyRejected = false, anyAccepted = false;

  for (const r of input.items) {
    const line = po.items.find((i) => String(i.ingredient) === r.ingredient);
    if (!line) throw ApiError.badRequest('Received item is not on the purchase order');
    if (r.acceptedQty > r.receivedQty) throw ApiError.badRequest(`Accepted quantity exceeds received for ${line.name}`);
    const pending = round3(line.quantity - line.receivedQty);
    if (r.acceptedQty > pending + 1e-6) throw ApiError.badRequest(`${line.name}: only ${pending} ${line.unit} pending on this order`);
    if (r.receivedQty <= 0) continue;
    const rejected = round3(r.receivedQty - r.acceptedQty);
    anyRejected ||= rejected > 0;
    anyAccepted ||= r.acceptedQty > 0;
    line.receivedQty = round3(line.receivedQty + r.acceptedQty);
    if (r.acceptedQty > 0) {
      await applyMovement({
        restaurant: a.restaurant, branch: a.branch, ingredient: r.ingredient, type: 'PURCHASE', quantity: r.acceptedQty,
        unitCost: line.unitPrice, refType: 'GRN', refNumber: number, batchNo: r.batchNo ?? number, expiryDate: r.expiryDate, user: a.user,
        reason: `Received against ${po.number}`,
      }, session);
      await Ingredient.updateOne({ _id: r.ingredient }, { $set: { costPerUnit: line.unitPrice }, $push: { costHistory: { cost: line.unitPrice, at: new Date(), source: po.number } } }, { session });
    }
    totalValue += r.acceptedQty * line.unitPrice * (1 + (line.taxRate ?? 0) / 100);
    lines.push({ ingredient: r.ingredient, name: line.name, unit: line.unit, receivedQty: r.receivedQty, acceptedQty: r.acceptedQty, rejectedQty: rejected, unitPrice: line.unitPrice, batchNo: r.batchNo, expiryDate: r.expiryDate, qcNotes: r.qcNotes });
  }
  if (!lines.length) throw ApiError.badRequest('Nothing received');

  const complete = po.items.every((i) => i.receivedQty >= i.quantity - 1e-6);
  po.status = complete ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
  po.timeline.push({ status: po.status, at: new Date(), by: a.user as never, note: number });
  await po.save({ session });

  const [grn] = await GoodsReceivedNote.create([{
    restaurant: a.restaurant, branch: a.branch, purchaseOrder: po._id, supplier: po.supplier, number, items: lines,
    qcStatus: !anyAccepted ? 'FAILED' : anyRejected ? 'PARTIAL' : 'PASSED', totalValue: round2(totalValue), notes: input.notes, receivedBy: a.user,
  }], { session });
  return { grn, po };
}

/** Records the supplier's invoice; it becomes payable (supplier outstanding). */
export async function recordInvoice(poId: string, a: Actor, inv: { number: string; date: Date; amount: number }, session: ClientSession) {
  const po = await PurchaseOrder.findOne({ _id: poId, branch: a.branch }).session(session);
  if (!po) throw ApiError.notFound('Purchase order');
  if (!['PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED'].includes(po.status)) throw ApiError.badRequest('Receive goods before recording the supplier invoice');
  if (po.invoice?.number) throw ApiError.conflict('An invoice is already recorded for this order');
  const supplier = await Supplier.findById(po.supplier).session(session);
  const due = new Date(inv.date); due.setDate(due.getDate() + (supplier?.paymentTermsDays ?? 30));
  po.invoice = { ...inv, dueDate: due } as never;
  po.paymentStatus = 'UNPAID';
  await po.save({ session });
  await Supplier.updateOne({ _id: po.supplier }, { $inc: { outstanding: inv.amount } }, { session });
  return po;
}

export async function paySupplier(a: Actor, p: { supplier: string; purchaseOrder?: string; amount: number; method: string; reference?: string; notes?: string; idempotencyKey?: string }, session: ClientSession) {
  const supplier = await Supplier.findOne({ _id: p.supplier, restaurant: a.restaurant }).session(session);
  if (!supplier) throw ApiError.notFound('Supplier');
  if (p.amount > round2(supplier.outstanding) + 0.01) throw ApiError.badRequest(`Amount exceeds outstanding balance (${round2(supplier.outstanding)})`);
  if (p.purchaseOrder) {
    const po = await PurchaseOrder.findById(p.purchaseOrder).session(session);
    if (!po?.invoice?.amount) throw ApiError.badRequest('Purchase order has no invoice');
    const due = round2(po.invoice.amount - po.paidAmount);
    if (p.amount > due + 0.01) throw ApiError.badRequest(`Amount exceeds invoice balance (${due})`);
    po.paidAmount = round2(po.paidAmount + p.amount);
    po.paymentStatus = po.paidAmount >= po.invoice.amount - 0.01 ? 'PAID' : 'PARTIAL';
    if (po.paymentStatus === 'PAID' && po.status === 'RECEIVED') po.status = 'CLOSED';
    await po.save({ session });
  }
  const number = await nextNumber(`SPAY:${a.restaurant}`, 'SPAY', session);
  const payment = await new SupplierPayment({ ...p, number, restaurant: a.restaurant, branch: a.branch, user: a.user }).save({ session });
  supplier.outstanding = round2(supplier.outstanding - p.amount);
  await supplier.save({ session });
  return payment;
}

export async function returnGoods(poId: string, a: Actor, input: { items: { ingredient: string; quantity: number }[]; reason: string }, session: ClientSession) {
  const po = await PurchaseOrder.findOne({ _id: poId, branch: a.branch }).session(session);
  if (!po) throw ApiError.notFound('Purchase order');
  const number = await nextNumber(`PRT:${a.branch}`, 'PRT', session);
  let total = 0;
  const lines = [];
  for (const r of input.items) {
    const line = po.items.find((i) => String(i.ingredient) === r.ingredient);
    if (!line) throw ApiError.badRequest('Item not on purchase order');
    if (r.quantity > line.receivedQty - line.returnedQty + 1e-6) throw ApiError.badRequest(`Cannot return more ${line.name} than received`);
    line.returnedQty = round3(line.returnedQty + r.quantity);
    await applyMovement({ restaurant: a.restaurant, branch: a.branch, ingredient: r.ingredient, type: 'PURCHASE_RETURN', quantity: -r.quantity, refType: 'PURCHASE_RETURN', refNumber: number, reason: input.reason, user: a.user }, session);
    const value = round2(r.quantity * line.unitPrice * (1 + (line.taxRate ?? 0) / 100));
    total += value;
    lines.push({ ingredient: r.ingredient, name: line.name, quantity: r.quantity, unitPrice: line.unitPrice });
  }
  await po.save({ session });
  // A return issues a debit note: reduce what we owe if the invoice was already booked.
  if (po.invoice?.amount) await Supplier.updateOne({ _id: po.supplier }, { $inc: { outstanding: -round2(total) } }, { session });
  const [doc] = await PurchaseReturn.create([{ restaurant: a.restaurant, branch: a.branch, purchaseOrder: po._id, supplier: po.supplier, number, items: lines, totalValue: round2(total), reason: input.reason, user: a.user }], { session });
  return doc;
}

interface DirectReceiptInput {
  supplier: string;
  items: { ingredient: string; quantity: number; unitPrice: number; taxRate?: number; batchNo?: string; expiryDate?: Date; rejectedQty?: number; qcNotes?: string }[];
  invoice?: { number: string; date: Date; amount?: number };
  notes?: string;
}

/**
 * Scan-and-receive for goods that arrive without a prior purchase order (market runs, walk-in deliveries).
 * Runs the normal workflow in one transaction: an approved, ordered PO → GRN with QC → optional supplier invoice,
 * so the receipt stays linked to a supplier, shows in purchase reports and builds supplier outstanding.
 */
export async function directReceipt(a: Actor, input: DirectReceiptInput, session: ClientSession) {
  const supplier = await Supplier.findOne({ _id: input.supplier, restaurant: a.restaurant }).session(session).lean();
  if (!supplier) throw ApiError.notFound('Supplier');
  // Merge repeated scans of the same ingredient into one PO line.
  const merged = new Map<string, DirectReceiptInput['items'][number]>();
  for (const i of input.items) {
    const prev = merged.get(i.ingredient);
    if (prev && prev.unitPrice === i.unitPrice && (prev.batchNo ?? '') === (i.batchNo ?? '')) { prev.quantity = round3(prev.quantity + i.quantity); prev.rejectedQty = round3((prev.rejectedQty ?? 0) + (i.rejectedQty ?? 0)); }
    else merged.set(prev ? `${i.ingredient}:${merged.size}` : i.ingredient, { ...i });
  }
  const items = [...merged.values()];
  const byIngredient = new Map<string, { ingredient: string; quantity: number; unitPrice: number; taxRate?: number }>();
  for (const i of items) {
    const line = byIngredient.get(i.ingredient);
    if (line) { if (line.unitPrice !== i.unitPrice) throw ApiError.badRequest('One ingredient cannot have two prices in a single receipt'); line.quantity = round3(line.quantity + i.quantity); }
    else byIngredient.set(i.ingredient, { ingredient: i.ingredient, quantity: i.quantity, unitPrice: i.unitPrice, taxRate: i.taxRate });
  }
  const built = await buildItems([...byIngredient.values()]);
  const number = await nextNumber(`PO:${a.branch}`, 'PO', session);
  const now = new Date();
  const [po] = await PurchaseOrder.create([{
    restaurant: a.restaurant, branch: a.branch, supplier: supplier._id, number, status: 'ORDERED', ...built,
    notes: input.notes ?? 'Direct receipt (scanned)', requestedBy: a.user, approvedBy: a.user, approvedAt: now,
    timeline: [
      { status: 'APPROVED', at: now, by: a.user, note: 'Direct receipt by scan' },
      { status: 'ORDERED', at: now, by: a.user },
    ],
  }], { session });
  const { grn, po: received } = await receiveGoods(String(po._id), a, {
    notes: input.notes,
    items: items.map((i) => ({ ingredient: i.ingredient, receivedQty: round3(i.quantity + (i.rejectedQty ?? 0)), acceptedQty: i.quantity, batchNo: i.batchNo, expiryDate: i.expiryDate, qcNotes: i.qcNotes })),
  }, session);
  let final = received;
  if (input.invoice?.number) {
    final = await recordInvoice(String(po._id), a, { number: input.invoice.number, date: input.invoice.date, amount: input.invoice.amount ?? built.grandTotal }, session);
  }
  return { po: final, grn };
}
