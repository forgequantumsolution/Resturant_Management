import { getRedis } from '../config/redis';
import { logger } from '../config/logger';
import { Branch } from '../modules/org/org.model';
import { KitchenTicket } from '../modules/orders/order.model';
import { StockBatch } from '../modules/inventory/inventory.model';
import { Expense } from '../modules/expenses/expense.model';
import { nextDate } from '../modules/expenses/expense.routes';
import { nextNumber } from '../modules/common/counter.model';
import { PurchaseOrder } from '../modules/purchases/purchase.model';
import { Reservation, Table } from '../modules/tables/table.model';
import { notify } from '../modules/notifications/notification.service';
import { emitToBranch } from './socket';

/**
 * Lightweight scheduler. A Redis lock ensures each job runs on only one instance
 * when the API is horizontally scaled.
 */
async function withLock(name: string, ttlSec: number, fn: () => Promise<void>) {
  const r = getRedis();
  if (r && r.status === 'ready') {
    const got = await r.set(`lock:job:${name}`, '1', 'EX', ttlSec, 'NX').catch(() => null);
    if (!got) return;
  }
  try { await fn(); } catch (err) { logger.error({ err, job: name }, 'Job failed'); }
}

async function delayedKitchenOrders() {
  const branches = await Branch.find({ isActive: true }).select('restaurant settings.kdsDelayMinutes').lean();
  for (const b of branches) {
    const limit = new Date(Date.now() - (b.settings?.kdsDelayMinutes ?? 20) * 60_000);
    const late = await KitchenTicket.find({ branch: b._id, status: { $in: ['NEW', 'ACCEPTED', 'PREPARING'] }, createdAt: { $lte: limit } }).lean();
    for (const k of late) {
      await notify({ restaurant: String(b.restaurant), branch: String(b._id), module: 'kitchen', type: 'warning', title: `${k.number} is delayed`, message: `${k.tableName} · waiting ${Math.round((Date.now() - +k.createdAt) / 60000)} min`, link: '/kitchen', dedupeKey: `kot-delay:${k._id}`, dedupeHours: 24 });
    }
  }
}

async function expiringBatches() {
  const soon = new Date(Date.now() + 3 * 86400_000);
  const batches = await StockBatch.find({ remainingQty: { $gt: 0 }, expiryDate: { $lte: soon } }).populate('ingredient', 'name unit restaurant').lean();
  for (const b of batches) {
    const ing = b.ingredient as unknown as { name: string; unit: string; restaurant: string };
    const expired = b.expiryDate! < new Date();
    await notify({ restaurant: String(ing?.restaurant), branch: String(b.branch), module: 'inventory', type: expired ? 'danger' : 'warning', title: `${ing?.name} batch ${b.batchNo} ${expired ? 'has expired' : 'expires soon'}`, message: `${b.remainingQty} ${ing?.unit} · ${b.expiryDate!.toLocaleDateString('en-IN')}`, link: '/inventory?tab=batches', dedupeKey: `expiry:${b._id}:${expired}`, dedupeHours: 24 });
  }
}

async function recurringExpenses() {
  const due = await Expense.find({ isRecurring: true, 'recurrence.nextDate': { $lte: new Date() } });
  for (const e of due) {
    await Expense.create({
      restaurant: e.restaurant, branch: e.branch, category: e.category, title: e.title, amount: e.amount, taxAmount: e.taxAmount,
      date: e.recurrence!.nextDate ?? new Date(), paidTo: e.paidTo, paymentMethod: e.paymentMethod, status: 'PENDING', recurringParent: e._id,
      number: await nextNumber(`EXP:${e.branch}`, 'EXP'), notes: `Auto-generated from ${e.number}`, createdBy: e.createdBy,
    });
    e.recurrence!.nextDate = nextDate(e.recurrence!.nextDate!, e.recurrence!.frequency as 'WEEKLY' | 'MONTHLY');
    await e.save();
  }
}

async function supplierDueReminders() {
  const soon = new Date(Date.now() + 3 * 86400_000);
  const pos = await PurchaseOrder.find({ paymentStatus: { $in: ['UNPAID', 'PARTIAL'] }, 'invoice.dueDate': { $lte: soon } }).populate('supplier', 'name').lean();
  for (const p of pos) {
    const overdue = p.invoice!.dueDate! < new Date();
    await notify({ restaurant: String(p.restaurant), branch: String(p.branch), module: 'suppliers', type: overdue ? 'danger' : 'warning', title: `${overdue ? 'Overdue' : 'Upcoming'} supplier payment · ${(p.supplier as unknown as { name: string })?.name}`, message: `${p.number}: ₹${(p.invoice!.amount ?? 0) - p.paidAmount} due ${p.invoice!.dueDate!.toLocaleDateString('en-IN')}`, link: `/purchases/${p._id}`, dedupeKey: `supdue:${p._id}:${overdue}`, dedupeHours: 24 });
  }
}

/** Holds tables for confirmed reservations starting within the hour. */
async function holdReservedTables() {
  const soon = new Date(Date.now() + 60 * 60_000);
  const rs = await Reservation.find({ status: 'CONFIRMED', table: { $ne: null }, reservedAt: { $gte: new Date(Date.now() - 15 * 60_000), $lte: soon } }).lean();
  for (const r of rs) {
    const u = await Table.updateOne({ _id: r.table, status: 'AVAILABLE', currentOrder: null }, { $set: { status: 'RESERVED' } });
    if (u.modifiedCount) emitToBranch(String(r.branch), 'table:updated', {});
  }
}

export function startJobs() {
  const every = (name: string, ms: number, fn: () => Promise<void>) => {
    setTimeout(() => withLock(name, Math.floor(ms / 1000) - 1, fn), 5_000);
    setInterval(() => withLock(name, Math.floor(ms / 1000) - 1, fn), ms).unref();
  };
  every('kot-delay', 60_000, delayedKitchenOrders);
  every('reserve-hold', 5 * 60_000, holdReservedTables);
  every('expiry', 60 * 60_000, expiringBatches);
  every('recurring-expenses', 60 * 60_000, recurringExpenses);
  every('supplier-dues', 6 * 60 * 60_000, supplierDueReminders);
  logger.info('Background jobs scheduled');
}
