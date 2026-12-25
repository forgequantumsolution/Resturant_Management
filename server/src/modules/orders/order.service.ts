import type { ClientSession } from 'mongoose';
import { withTransaction } from '../../config/db';
import { ApiError } from '../../core/http';
import { emitToBranch } from '../../core/socket';
import { round2, round3 } from '../../core/validate';
import { Coupon, Invoice } from '../billing/billing.model';
import { computeTotals, type DiscountInput } from '../billing/pricing';
import { nextNumber } from '../common/counter.model';
import { Customer } from '../customers/customer.model';
import { Stock } from '../inventory/inventory.model';
import { applyMovement, checkLowStock } from '../inventory/inventory.service';
import { MenuItem } from '../menu/menu.model';
import { branchPrice, isAvailable, requirementsFor } from '../menu/menu.service';
import { notify } from '../notifications/notification.service';
import { Branch } from '../org/org.model';
import { Table } from '../tables/table.model';
import { KitchenTicket, Order } from './order.model';

export interface Actor { restaurant: string; branch: string; user: string; name?: string }
export interface LineInput { menuItem: string; quantity: number; variant?: string; addons?: string[]; notes?: string }
type OrderDoc = InstanceType<typeof Order>;
type ItemDoc = OrderDoc['items'][number];

export async function branchSettings(branchId: string, session?: ClientSession) {
  const b = await Branch.findById(branchId).session(session ?? null).lean();
  if (!b) throw ApiError.notFound('Branch');
  return b.settings!;
}

const defaultTaxRate = (s: Awaited<ReturnType<typeof branchSettings>>) => s.taxes.reduce((a, t) => a + (t.rate ?? 0), 0);

/** Builds order lines with price/tax snapshots taken at the time of ordering. */
async function buildLines(a: Actor, inputs: LineInput[], session: ClientSession) {
  const settings = await branchSettings(a.branch, session);
  const items = await MenuItem.find({ _id: { $in: inputs.map((i) => i.menuItem) }, restaurant: a.restaurant, isDeleted: { $ne: true } })
    .populate('category', 'name').session(session).lean();
  return inputs.map((inp) => {
    const m = items.find((x) => String(x._id) === inp.menuItem);
    if (!m) throw ApiError.badRequest('Menu item not found');
    if (!isAvailable(m, a.branch)) throw ApiError.badRequest(`${m.name} is not available right now`);
    const variant = inp.variant ? m.variants.find((v) => v.name === inp.variant) : undefined;
    if (inp.variant && !variant) throw ApiError.badRequest(`Unknown variant ${inp.variant} for ${m.name}`);
    const addons = (inp.addons ?? []).map((n) => {
      const ad = m.addons.find((x) => x.name === n);
      if (!ad) throw ApiError.badRequest(`Unknown add-on ${n} for ${m.name}`);
      return { name: ad.name, price: ad.price ?? 0 };
    });
    const base = variant ? variant.price : branchPrice(m, a.branch);
    const unitPrice = round2(base + addons.reduce((s, x) => s + x.price, 0));
    return {
      menuItem: m._id, name: m.name, category: (m.category as unknown as { name: string })?.name,
      variant: variant ? { name: variant.name, price: variant.price, recipeMultiplier: variant.recipeMultiplier ?? 1 } : undefined,
      addons, quantity: inp.quantity, unitPrice, taxRate: m.taxRate ?? defaultTaxRate(settings),
      lineTotal: round2(unitPrice * inp.quantity), notes: inp.notes, status: 'PENDING', addedBy: a.user,
    };
  });
}

/** Ingredient requirements for a set of order lines (variants scale the recipe; add-ons may consume stock). */
async function requirementsForLines(lines: { menuItem: unknown; quantity: number; variant?: { recipeMultiplier?: number | null } | null; addons?: { name?: string | null }[] }[]) {
  const acc = new Map<string, number>();
  const menu = await MenuItem.find({ _id: { $in: lines.map((l) => l.menuItem) } }).lean();
  for (const l of lines) {
    const m = menu.find((x) => String(x._id) === String(l.menuItem));
    if (!m) continue;
    await requirementsFor(m as never, l.quantity * (l.variant?.recipeMultiplier ?? 1), acc);
    for (const ad of l.addons ?? []) {
      const def = m.addons.find((x) => x.name === ad.name);
      if (def?.ingredient && def.quantity && def.unit) {
        await requirementsFor({ price: 0, recipe: [{ ingredient: def.ingredient, quantity: def.quantity, unit: def.unit }] }, l.quantity, acc);
      }
    }
  }
  return acc;
}

/** Compares requirements to current branch stock (business rule 14). */
export async function shortagesFor(branch: string, lines: Parameters<typeof requirementsForLines>[0]) {
  const req = await requirementsForLines(lines);
  const stocks = await Stock.find({ branch, ingredient: { $in: [...req.keys()] } }).populate('ingredient', 'name unit').lean();
  const out: { ingredient: string; required: number; available: number; unit: string }[] = [];
  for (const [id, need] of req) {
    const s = stocks.find((x) => String((x.ingredient as unknown as { _id: string })._id) === id);
    const available = s?.quantity ?? 0;
    if (available < need) {
      const ing = s?.ingredient as unknown as { name: string; unit: string } | undefined;
      out.push({ ingredient: ing?.name ?? id, required: round3(need), available: round3(available), unit: ing?.unit ?? '' });
    }
  }
  return out;
}

async function guardShortage(a: Actor, lines: Parameters<typeof requirementsForLines>[0], session: ClientSession) {
  const settings = await branchSettings(a.branch, session);
  const shortages = await shortagesFor(a.branch, lines);
  if (shortages.length && settings.blockOrderOnShortage) {
    throw ApiError.conflict('Insufficient stock for this order', { code: 'STOCK_SHORTAGE', shortages });
  }
  return shortages;
}

export async function recalc(order: OrderDoc, session?: ClientSession) {
  const s = await branchSettings(String(order.branch), session);
  const lines = order.items.map((i) => ({ unitPrice: i.unitPrice, quantity: i.quantity, taxRate: i.taxRate, cancelled: i.status === 'CANCELLED' }));
  const d = (order.discount ?? {}) as { type?: string | null; value?: number | null; coupon?: string | null };
  let discount: DiscountInput | undefined = d.type ? { type: d.type as 'PERCENT' | 'FLAT', value: d.value ?? 0 } : undefined;
  if (d.coupon) {
    const c = await Coupon.findOne({ restaurant: order.restaurant, code: d.coupon }).session(session ?? null).lean();
    if (c) discount = { type: c.type as 'PERCENT' | 'FLAT', value: c.value, maxDiscount: c.maxDiscount ?? undefined };
  }
  const t = computeTotals(lines, s as never, order.type, discount);
  order.subtotal = t.subtotal;
  order.discount = { ...(order.discount ?? {}), amount: t.discountAmount } as never;
  order.taxes = t.taxes as never;
  order.taxTotal = t.taxTotal;
  order.serviceCharge = t.serviceCharge;
  order.deliveryCharge = t.deliveryCharge;
  order.packagingCharge = t.packagingCharge;
  order.roundOff = t.roundOff;
  order.grandTotal = t.grandTotal;
  if (order.paidAmount > 0) order.paymentStatus = order.paidAmount >= order.grandTotal ? 'PAID' : 'PARTIAL';
  return order;
}

const RANK: Record<string, number> = { PENDING: 0, NEW: 1, ACCEPTED: 2, PREPARING: 3, READY: 4, SERVED: 5 };

/** Order status follows the kitchen: derived from the least-advanced live item. */
function deriveStatus(order: OrderDoc) {
  if (['COMPLETED', 'CANCELLED'].includes(order.status)) return order.status;
  const live = order.items.filter((i) => i.status !== 'CANCELLED' && i.status !== 'PENDING');
  if (!live.length) return 'NEW';
  const ranks = live.map((i) => RANK[i.status]);
  const min = Math.min(...ranks), max = Math.max(...ranks);
  if (min >= 5) return 'SERVED';
  if (min >= 4) return 'READY';
  if (max >= 3) return 'PREPARING';
  if (max >= 2) return 'ACCEPTED';
  return 'NEW';
}

function pushStatus(order: OrderDoc, status: string, user?: string) {
  if (order.status === status) return;
  order.status = status as never;
  order.statusHistory.push({ status, at: new Date(), by: user as never });
}

/** Deducts recipe ingredients for the given lines exactly once (per-line flag). */
async function deductStock(a: Actor, order: OrderDoc, lines: ItemDoc[], session: ClientSession) {
  const todo = lines.filter((l) => !l.stockDeducted && l.status !== 'CANCELLED');
  if (!todo.length) return [];
  const settings = await branchSettings(a.branch, session);
  const req = await requirementsForLines(todo as never);
  for (const [ingredient, quantity] of req) {
    await applyMovement({
      restaurant: a.restaurant, branch: a.branch, ingredient, type: 'SALE', quantity: -quantity,
      refType: 'ORDER', refId: order._id, refNumber: order.number, user: a.user, allowNegative: settings.allowNegativeStock,
    }, session);
  }
  todo.forEach((l) => { l.stockDeducted = true; });
  return [...req.keys()];
}

async function reverseStock(a: Actor, order: OrderDoc, lines: ItemDoc[], reason: string, session: ClientSession) {
  const settings = await branchSettings(a.branch, session);
  const done = lines.filter((l) => l.stockDeducted);
  if (!done.length || !settings.reverseStockOnCancel) return;
  const req = await requirementsForLines(done as never);
  for (const [ingredient, quantity] of req) {
    await applyMovement({ restaurant: a.restaurant, branch: a.branch, ingredient, type: 'REVERSAL', quantity, refType: 'ORDER', refId: order._id, refNumber: order.number, reason, user: a.user }, session);
  }
  done.forEach((l) => { l.stockDeducted = false; });
}

async function createKot(a: Actor, order: OrderDoc, session: ClientSession) {
  const pending = order.items.filter((i) => i.status === 'PENDING');
  if (!pending.length) return null;
  const number = await nextNumber(`KOT:${a.branch}`, 'KOT', session, 4);
  const [kot] = await KitchenTicket.create([{
    restaurant: a.restaurant, branch: a.branch, order: order._id, orderNumber: order.number, number,
    orderType: order.type, tableName: order.tableName, priority: order.priority,
    items: pending.map((i) => ({ orderItem: i._id, name: i.name, variant: i.variant?.name, addons: i.addons.map((x) => x.name), quantity: i.quantity, notes: i.notes })),
  }], { session });
  pending.forEach((i) => { i.status = 'NEW'; i.kot = kot._id; });
  return kot;
}

function broadcast(order: OrderDoc, event: 'order:new' | 'order:updated' = 'order:updated') {
  emitToBranch(String(order.branch), event, { _id: order._id, number: order.number, status: order.status, type: order.type, tableName: order.tableName });
  emitToBranch(String(order.branch), 'dashboard:refresh', {});
}

export interface CreateOrderInput {
  type: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
  table?: string; guests?: number;
  customer?: { name?: string; phone?: string; id?: string };
  items: LineInput[];
  notes?: string; priority?: 'NORMAL' | 'HIGH' | 'RUSH';
  source?: 'POS' | 'WAITER' | 'ONLINE' | 'PHONE';
  sendToKitchen?: boolean;
  delivery?: { address: string; landmark?: string; distanceKm?: number; notes?: string };
}

async function resolveCustomer(a: Actor, c: CreateOrderInput['customer'], session: ClientSession) {
  if (c?.id) return Customer.findOne({ _id: c.id, restaurant: a.restaurant }).session(session);
  if (!c?.phone) return null;
  const existing = await Customer.findOne({ restaurant: a.restaurant, phone: c.phone }).session(session);
  if (existing) return existing;
  const [created] = await Customer.create([{ restaurant: a.restaurant, phone: c.phone, name: c.name || 'Guest' }], { session });
  return created;
}

export async function createOrder(a: Actor, input: CreateOrderInput) {
  const result = await withTransaction(async (session) => {
    let table = null;
    if (input.type === 'DINE_IN' && !input.table && (await branchSettings(a.branch, session)).requireTableForDineIn) {
      throw ApiError.badRequest('Select a table for dine-in orders');
    }
    if (input.type === 'DINE_IN' && input.table) {
      table = await Table.findOne({ _id: input.table, branch: a.branch, isActive: true }).session(session);
      if (!table) throw ApiError.notFound('Table');
      if (table.status === 'OUT_OF_SERVICE') throw ApiError.badRequest('Table is out of service');
      if (table.currentOrder) throw ApiError.conflict(`${table.name} already has an open order`, { orderId: table.currentOrder });
    }
    if (input.type === 'DELIVERY' && !input.delivery?.address) throw ApiError.badRequest('Delivery address is required');
    const customer = await resolveCustomer(a, input.customer, session);
    if (input.type === 'DELIVERY' && !customer) throw ApiError.badRequest('Customer phone is required for delivery');

    const lines = await buildLines(a, input.items, session);
    const shortages = await guardShortage(a, lines as never, session);
    const order = new Order({
      restaurant: a.restaurant, branch: a.branch, number: await nextNumber(`ORD:${a.branch}`, 'ORD', session, 6),
      type: input.type, source: input.source ?? 'POS', table: table?._id, tableName: table?.name ?? ({ DINE_IN: 'Counter', TAKEAWAY: 'Takeaway', DELIVERY: 'Delivery' } as const)[input.type],
      guests: input.guests, customer: customer?._id, customerName: customer?.name ?? input.customer?.name, customerPhone: customer?.phone ?? input.customer?.phone,
      waiter: a.user, items: lines, notes: input.notes, priority: input.priority ?? 'NORMAL', createdBy: a.user,
      delivery: input.type === 'DELIVERY' ? { ...input.delivery, status: 'PENDING' } : undefined,
      statusHistory: [{ status: 'NEW', at: new Date(), by: a.user }],
    });
    await recalc(order, session);
    let kot = null;
    if (input.sendToKitchen !== false) kot = await createKot(a, order, session);
    await order.save({ session });
    if (table) {
      table.status = 'OCCUPIED'; table.currentOrder = order._id; table.occupiedAt = new Date();
      await table.save({ session });
    }
    return { order, kot, shortages, table };
  });
  broadcast(result.order, 'order:new');
  if (result.kot) emitToBranch(a.branch, 'kot:new', result.kot);
  if (result.table) emitToBranch(a.branch, 'table:updated', { _id: result.table._id, status: 'OCCUPIED' });
  await notify({ restaurant: a.restaurant, branch: a.branch, module: 'kitchen', title: `New order ${result.order.number}`, message: `${result.order.tableName} · ${result.order.items.length} items`, link: '/kitchen' });
  return result;
}

async function loadOpen(a: Actor, orderId: string, session: ClientSession, allowCompleted = false) {
  const order = await Order.findOne({ _id: orderId, branch: a.branch }).session(session);
  if (!order) throw ApiError.notFound('Order');
  if (order.status === 'CANCELLED' || (order.status === 'COMPLETED' && !allowCompleted)) throw ApiError.badRequest(`Order is already ${order.status.toLowerCase()}`);
  return order;
}

export async function addItems(a: Actor, orderId: string, items: LineInput[], sendToKitchen = true) {
  const r = await withTransaction(async (session) => {
    const order = await loadOpen(a, orderId, session);
    if (order.paymentStatus === 'PAID') throw ApiError.badRequest('Order is fully paid; start a new order');
    const lines = await buildLines(a, items, session);
    const shortages = await guardShortage(a, lines as never, session);
    order.items.push(...(lines as never[]));
    await recalc(order, session);
    const kot = sendToKitchen ? await createKot(a, order, session) : null;
    pushStatus(order, deriveStatus(order), a.user);
    await order.save({ session });
    return { order, kot, shortages };
  });
  broadcast(r.order);
  if (r.kot) emitToBranch(a.branch, 'kot:new', r.kot);
  return r;
}

export async function sendToKitchen(a: Actor, orderId: string) {
  const r = await withTransaction(async (session) => {
    const order = await loadOpen(a, orderId, session);
    const kot = await createKot(a, order, session);
    if (!kot) throw ApiError.badRequest('No new items to send');
    pushStatus(order, deriveStatus(order), a.user);
    await order.save({ session });
    return { order, kot };
  });
  broadcast(r.order);
  emitToBranch(a.branch, 'kot:new', r.kot);
  return r.order;
}

export async function updateItemQuantity(a: Actor, orderId: string, itemId: string, quantity: number) {
  const order = await withTransaction(async (session) => {
    const o = await loadOpen(a, orderId, session);
    const item = o.items.id(itemId);
    if (!item) throw ApiError.notFound('Order item');
    if (item.status !== 'PENDING') throw ApiError.badRequest('Item already sent to kitchen; cancel it instead');
    item.quantity = quantity;
    item.lineTotal = round2(item.unitPrice * quantity);
    await recalc(o, session);
    await o.save({ session });
    return o;
  });
  broadcast(order);
  return order;
}

export async function cancelItem(a: Actor, orderId: string, itemId: string, reason: string) {
  const r = await withTransaction(async (session) => {
    const order = await loadOpen(a, orderId, session);
    const item = order.items.id(itemId);
    if (!item) throw ApiError.notFound('Order item');
    if (item.status === 'CANCELLED') throw ApiError.badRequest('Item already cancelled');
    if (item.status === 'PENDING') {
      order.items.pull(itemId);
    } else {
      await reverseStock(a, order, [item], `Item cancelled: ${reason}`, session);
      item.status = 'CANCELLED';
      item.cancelledReason = reason;
      if (item.kot) {
        const kot = await KitchenTicket.findById(item.kot).session(session);
        if (kot) {
          const ki = kot.items.find((x) => String(x.orderItem) === itemId);
          if (ki) ki.status = 'CANCELLED';
          if (kot.items.every((x) => x.status === 'CANCELLED')) kot.status = 'CANCELLED';
          await kot.save({ session });
        }
      }
    }
    await recalc(order, session);
    if (order.paidAmount > order.grandTotal) throw ApiError.badRequest('Order total would fall below the amount paid; issue a refund first');
    pushStatus(order, deriveStatus(order), a.user);
    await order.save({ session });
    return order;
  });
  broadcast(r);
  emitToBranch(a.branch, 'kot:updated', { order: r._id });
  return r;
}

export async function applyDiscount(a: Actor, orderId: string, d: { type?: 'PERCENT' | 'FLAT'; value?: number; reason?: string; coupon?: string }) {
  const order = await withTransaction(async (session) => {
    const o = await loadOpen(a, orderId, session);
    if (o.paymentStatus !== 'UNPAID') throw ApiError.badRequest('Discounts must be applied before payment');
    if (d.coupon) {
      const c = await Coupon.findOne({ restaurant: a.restaurant, code: d.coupon.toUpperCase(), isActive: true }).session(session).lean();
      const now = new Date();
      if (!c) throw ApiError.badRequest('Invalid coupon code');
      if ((c.validFrom && c.validFrom > now) || (c.validTo && c.validTo < now)) throw ApiError.badRequest('Coupon is not valid today');
      if (c.usageLimit && c.usedCount >= c.usageLimit) throw ApiError.badRequest('Coupon usage limit reached');
      if (o.subtotal < (c.minOrderValue ?? 0)) throw ApiError.badRequest(`Minimum order value is ${c.minOrderValue}`);
      o.discount = { coupon: c.code, type: c.type, value: c.value, reason: c.description ?? `Coupon ${c.code}`, amount: 0 } as never;
    } else if (!d.type || !d.value) {
      o.discount = { amount: 0 } as never;
    } else {
      if (d.type === 'PERCENT' && d.value > 100) throw ApiError.badRequest('Percentage cannot exceed 100');
      o.discount = { type: d.type, value: d.value, reason: d.reason, amount: 0 } as never;
    }
    await recalc(o, session);
    await o.save({ session });
    return o;
  });
  broadcast(order);
  return order;
}

/** Kitchen ticket progression; item statuses and order status follow. */
export async function updateKot(a: Actor, kotId: string, status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED', opts: { itemId?: string; chef?: { id: string; name: string } } = {}) {
  let touched: string[] = [];
  const r = await withTransaction(async (session) => {
    const kot = await KitchenTicket.findOne({ _id: kotId, branch: a.branch }).session(session);
    if (!kot) throw ApiError.notFound('Kitchen ticket');
    if (kot.status === 'CANCELLED') throw ApiError.badRequest('Ticket was cancelled');
    const order = await Order.findById(kot.order).session(session);
    if (!order) throw ApiError.notFound('Order');

    const targets = kot.items.filter((i) => i.status !== 'CANCELLED' && (!opts.itemId || String(i.orderItem) === opts.itemId));
    for (const ki of targets) {
      if (RANK[status] < RANK[ki.status as string]) continue; // never move backwards
      ki.status = status;
      const oi = order.items.id(ki.orderItem!);
      if (oi && oi.status !== 'CANCELLED') oi.status = status;
    }
    const liveRanks = kot.items.filter((i) => i.status !== 'CANCELLED').map((i) => RANK[i.status as string]);
    const kotRank = Math.min(...liveRanks);
    const kotStatus = (Object.keys(RANK).find((k) => RANK[k] === kotRank) ?? status) as never;
    const now = new Date();
    if (RANK[kotStatus] > RANK[kot.status]) {
      kot.status = kotStatus;
      if (kotStatus === 'ACCEPTED') kot.acceptedAt = now;
      if (kotStatus === 'PREPARING') { kot.startedAt = now; kot.acceptedAt ??= now; }
      if (kotStatus === 'READY') kot.readyAt = now;
      if (kotStatus === 'SERVED') kot.servedAt = now;
    }
    if (opts.chef) { kot.chef = opts.chef.id as never; kot.chefName = opts.chef.name; }

    const settings = await branchSettings(a.branch, session);
    if (settings.deductStockAt === 'PREPARING' && RANK[status] >= RANK.PREPARING) {
      const lines = targets.map((t) => order.items.id(t.orderItem!)).filter(Boolean) as ItemDoc[];
      touched = await deductStock(a, order, lines, session);
    }
    pushStatus(order, deriveStatus(order), a.user);
    if (order.status === 'SERVED' && order.paymentStatus === 'PAID') touched.push(...(await completeInSession(a, order, session)));
    await kot.save({ session });
    await order.save({ session });
    return { kot, order };
  });
  emitToBranch(a.branch, 'kot:updated', r.kot);
  broadcast(r.order);
  if (r.kot.status === 'READY') {
    await notify({ restaurant: a.restaurant, branch: a.branch, module: 'orders', type: 'success', title: `${r.kot.tableName}: order ready`, message: `${r.kot.number} · ${r.order.number}`, link: '/orders' });
  }
  await checkLowStock(a.restaurant, a.branch, touched);
  return r;
}

export async function markServed(a: Actor, orderId: string) {
  const kots = await KitchenTicket.find({ order: orderId, branch: a.branch, status: { $nin: ['SERVED', 'CANCELLED'] } }).select('_id');
  for (const k of kots) await updateKot(a, String(k._id), 'SERVED');
  return Order.findById(orderId);
}

/** Completion: deduct remaining stock, free the table, update customer stats. Called inside a transaction. */
export async function completeInSession(a: Actor, order: OrderDoc, session: ClientSession) {
  const touched = await deductStock(a, order, order.items, session);
  pushStatus(order, 'COMPLETED', a.user);
  order.completedAt = new Date();
  order.items.forEach((i) => { if (!['CANCELLED'].includes(i.status)) i.status = 'SERVED'; });
  await KitchenTicket.updateMany({ order: order._id, status: { $nin: ['SERVED', 'CANCELLED'] } }, { $set: { status: 'SERVED', servedAt: new Date() } }, { session });
  if (order.table) {
    await Table.updateOne({ _id: order.table, currentOrder: order._id }, { $set: { status: 'CLEANING' }, $unset: { currentOrder: 1, occupiedAt: 1 } }, { session });
  }
  if (order.type === 'DELIVERY' && order.delivery && order.delivery.status !== 'DELIVERED') {
    order.delivery.status = 'DELIVERED'; order.delivery.deliveredAt = new Date();
  }
  if (order.customer) {
    await Customer.updateOne({ _id: order.customer }, { $inc: { visits: 1 }, $set: { lastVisitAt: new Date() } }, { session });
  }
  return touched;
}

export async function completeOrder(a: Actor, orderId: string) {
  let touched: string[] = [];
  const order = await withTransaction(async (session) => {
    const o = await loadOpen(a, orderId, session);
    if (o.paymentStatus !== 'PAID') throw ApiError.badRequest('Settle the bill before completing the order');
    touched = await completeInSession(a, o, session);
    await o.save({ session });
    return o;
  });
  broadcast(order);
  if (order.table) emitToBranch(a.branch, 'table:updated', { _id: order.table, status: 'CLEANING' });
  await checkLowStock(a.restaurant, a.branch, touched);
  return order;
}

export async function cancelOrder(a: Actor, orderId: string, reason: string) {
  const order = await withTransaction(async (session) => {
    // Completed orders can be cancelled only after a full refund.
    const o = await loadOpen(a, orderId, session, true);
    if (o.paidAmount > 0) throw ApiError.badRequest('Refund the payments before cancelling this order');
    await reverseStock(a, o, o.items, `Order cancelled: ${reason}`, session);
    o.items.forEach((i) => { i.status = 'CANCELLED'; });
    o.cancelledReason = reason;
    pushStatus(o, 'CANCELLED', a.user);
    await KitchenTicket.updateMany({ order: o._id }, { $set: { status: 'CANCELLED', 'items.$[].status': 'CANCELLED' } }, { session });
    if (o.table) await Table.updateOne({ _id: o.table, currentOrder: o._id }, { $set: { status: 'AVAILABLE' }, $unset: { currentOrder: 1, occupiedAt: 1 } }, { session });
    await Invoice.updateMany({ order: o._id, active: true }, { $set: { status: 'VOID', voidReason: reason }, $unset: { active: 1 } }, { session });
    await o.save({ session });
    return o;
  });
  broadcast(order);
  emitToBranch(a.branch, 'kot:updated', { order: order._id });
  if (order.table) emitToBranch(a.branch, 'table:updated', { _id: order.table, status: 'AVAILABLE' });
  return order;
}

export async function transferTable(a: Actor, orderId: string, tableId: string) {
  const order = await withTransaction(async (session) => {
    const o = await loadOpen(a, orderId, session);
    if (o.type !== 'DINE_IN') throw ApiError.badRequest('Only dine-in orders have tables');
    const target = await Table.findOne({ _id: tableId, branch: a.branch, isActive: true }).session(session);
    if (!target) throw ApiError.notFound('Table');
    if (target.currentOrder || ['OUT_OF_SERVICE'].includes(target.status)) throw ApiError.conflict(`${target.name} is not free`);
    // A counter order has no table to release; it simply gets one.
    if (o.table) await Table.updateOne({ _id: o.table, currentOrder: o._id }, { $set: { status: 'CLEANING' }, $unset: { currentOrder: 1, occupiedAt: 1 } }, { session });
    target.status = 'OCCUPIED'; target.currentOrder = o._id; target.occupiedAt = new Date();
    await target.save({ session });
    o.table = target._id; o.tableName = target.name;
    await KitchenTicket.updateMany({ order: o._id }, { $set: { tableName: target.name } }, { session });
    await o.save({ session });
    return o;
  });
  broadcast(order);
  emitToBranch(a.branch, 'table:updated', {});
  return order;
}

/** Merges other open, unpaid orders into `targetId` (bill merge / table merge). */
export async function mergeOrders(a: Actor, targetId: string, sourceIds: string[]) {
  const order = await withTransaction(async (session) => {
    const target = await loadOpen(a, targetId, session);
    for (const sid of sourceIds) {
      if (sid === targetId) continue;
      const src = await loadOpen(a, sid, session);
      if (src.paidAmount > 0 || target.paidAmount > 0) throw ApiError.badRequest('Paid orders cannot be merged');
      src.items.forEach((i) => target.items.push(i.toObject()));
      src.items.forEach((i) => { i.status = 'CANCELLED'; });
      src.mergedInto = target._id;
      src.cancelledReason = `Merged into ${target.number}`;
      pushStatus(src, 'CANCELLED', a.user);
      await KitchenTicket.updateMany({ order: src._id }, { $set: { order: target._id, orderNumber: target.number, tableName: target.tableName } }, { session });
      if (src.table) {
        await Table.updateOne({ _id: src.table }, { $set: { status: 'OCCUPIED', mergedInto: target.table, currentOrder: target._id } }, { session });
      }
      await src.save({ session });
    }
    await recalc(target, session);
    pushStatus(target, deriveStatus(target), a.user);
    await target.save({ session });
    return target;
  });
  broadcast(order);
  emitToBranch(a.branch, 'table:updated', {});
  return order;
}

/** Split bill by items: moves selected lines to a new order on the same table. */
export async function splitOrder(a: Actor, orderId: string, itemIds: string[]) {
  const r = await withTransaction(async (session) => {
    const src = await loadOpen(a, orderId, session);
    if (src.paidAmount > 0) throw ApiError.badRequest('Split before taking payment');
    const moving = src.items.filter((i) => itemIds.includes(String(i._id)) && i.status !== 'CANCELLED');
    if (!moving.length || moving.length === src.items.filter((i) => i.status !== 'CANCELLED').length) throw ApiError.badRequest('Select some, but not all, items to split');
    const child = new Order({
      ...src.toObject(), _id: undefined, number: await nextNumber(`ORD:${a.branch}`, 'ORD', session, 6), items: moving.map((m) => m.toObject()),
      discount: { amount: 0 }, paidAmount: 0, paymentStatus: 'UNPAID', invoice: undefined, statusHistory: [{ status: src.status, at: new Date(), by: a.user }],
      notes: `Split from ${src.number}`, createdAt: undefined, updatedAt: undefined,
    });
    moving.forEach((m) => src.items.pull(m._id));
    await recalc(src, session); await recalc(child, session);
    await src.save({ session }); await child.save({ session });
    return { src, child };
  });
  broadcast(r.src); broadcast(r.child, 'order:new');
  return r;
}

export async function assignDelivery(a: Actor, orderId: string, partner: { id: string; name: string }, etaMinutes: number) {
  const order = await Order.findOne({ _id: orderId, branch: a.branch, type: 'DELIVERY' });
  if (!order) throw ApiError.notFound('Delivery order');
  order.delivery = { ...(order.delivery as object), partner: partner.id, partnerName: partner.name, status: 'ASSIGNED', assignedAt: new Date(), eta: new Date(Date.now() + etaMinutes * 60_000) } as never;
  await order.save();
  broadcast(order);
  return order;
}

export async function updateDeliveryStatus(a: Actor, orderId: string, status: 'PICKED_UP' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED', notes?: string) {
  let touched: string[] = [];
  const order = await withTransaction(async (session) => {
    const o = await Order.findOne({ _id: orderId, branch: a.branch, type: 'DELIVERY' }).session(session);
    if (!o?.delivery) throw ApiError.notFound('Delivery order');
    if (!o.delivery.partner && status !== 'FAILED') throw ApiError.badRequest('Assign a delivery partner first');
    o.delivery.status = status;
    if (notes) o.delivery.notes = notes;
    if (status === 'PICKED_UP') o.delivery.pickedAt = new Date();
    if (status === 'DELIVERED') {
      o.delivery.deliveredAt = new Date();
      if (o.status !== 'COMPLETED') {
        o.items.forEach((i) => { if (i.status !== 'CANCELLED') i.status = 'SERVED'; });
        pushStatus(o, 'SERVED', a.user);
        if (o.paymentStatus === 'PAID') touched = await completeInSession(a, o, session);
      }
    }
    await o.save({ session });
    return o;
  });
  broadcast(order);
  await checkLowStock(a.restaurant, a.branch, touched);
  return order;
}
