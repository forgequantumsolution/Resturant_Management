import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authorize, requireBranch } from '../../core/auth';
import { ApiError, created, ok } from '../../core/http';
import { paginate, parseList, searchFilter } from '../../core/query';
import type { Filter } from '../../core/types';
import { objectId, validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { Invoice, Payment } from '../billing/billing.model';
import { Employee } from '../hr/hr.model';
import { KitchenTicket, ORDER_STATUS, Order } from './order.model';
import * as svc from './order.service';

const line = z.object({ menuItem: objectId(), quantity: z.coerce.number().int().min(1).max(99), variant: z.string().optional(), addons: z.array(z.string()).optional(), notes: z.string().max(200).optional() });
const createSchema = z.object({
  type: z.enum(['DINE_IN', 'TAKEAWAY', 'DELIVERY']),
  table: objectId().optional(),
  guests: z.coerce.number().int().min(1).optional(),
  customer: z.object({ id: objectId().optional(), name: z.string().optional(), phone: z.string().min(10).max(15).optional() }).optional(),
  items: z.array(line).min(1, 'Add at least one item'),
  notes: z.string().optional(),
  priority: z.enum(['NORMAL', 'HIGH', 'RUSH']).optional(),
  source: z.enum(['POS', 'WAITER', 'ONLINE', 'PHONE']).optional(),
  sendToKitchen: z.boolean().optional(),
  delivery: z.object({ address: z.string().min(5), landmark: z.string().optional(), distanceKm: z.coerce.number().optional(), notes: z.string().optional() }).optional(),
});

const actor = (req: Request): svc.Actor => ({ restaurant: req.auth!.restaurantId, branch: req.branchId!, user: req.auth!.userId, name: req.auth!.name });
const id = (req: Request) => String(req.params.id);

export const orderRouter = Router();
orderRouter.use(requireBranch);

orderRouter.get('/', authorize('orders', 'view'), async (req, res) => {
  const p = parseList(req);
  const f: Filter = { branch: req.branchId, ...searchFilter(p.search, ['number', 'customerName', 'customerPhone', 'tableName']) };
  if (req.query.status === 'OPEN') f.status = { $nin: ['COMPLETED', 'CANCELLED'] };
  else if (req.query.status && ORDER_STATUS.includes(req.query.status as never)) f.status = req.query.status;
  if (req.query.type) f.type = req.query.type;
  if (req.query.paymentStatus) f.paymentStatus = req.query.paymentStatus;
  if (req.query.deliveryStatus) f['delivery.status'] = req.query.deliveryStatus;
  if (p.from || p.to) f.createdAt = { ...(p.from && { $gte: p.from }), ...(p.to && { $lte: p.to }) };
  const { items, meta } = await paginate(Order, f, p, { populate: { path: 'waiter', select: 'name' } as never });
  ok(res, items, meta);
});

orderRouter.get('/:id', authorize('orders', 'view'), async (req, res) => {
  const order = await Order.findOne({ _id: id(req), branch: req.branchId }).populate('waiter', 'name').populate('customer').populate('statusHistory.by', 'name').lean();
  if (!order) throw ApiError.notFound('Order');
  const [kots, invoice, payments] = await Promise.all([
    KitchenTicket.find({ order: order._id }).sort('createdAt').lean(),
    Invoice.findOne({ order: order._id, active: true }).lean(),
    Payment.find({ order: order._id }).populate('user', 'name').sort('createdAt').lean(),
  ]);
  ok(res, { ...order, kots, invoice, payments });
});

orderRouter.post('/check-stock', authorize('orders', 'create'), validateBody(z.object({ items: z.array(line).min(1) })), async (req, res) => {
  ok(res, await svc.shortagesFor(req.branchId!, req.body.items.map((i: z.infer<typeof line>) => ({ menuItem: i.menuItem, quantity: i.quantity }))));
});

orderRouter.post('/', authorize('orders', 'create'), validateBody(createSchema), async (req, res) => {
  const r = await svc.createOrder(actor(req), req.body);
  await audit(req, { module: 'orders', action: 'create', entityId: r.order._id, summary: `Order ${r.order.number} (${r.order.type}) ₹${r.order.grandTotal}` });
  created(res, { order: r.order, shortages: r.shortages });
});

orderRouter.post('/:id/items', authorize('orders', 'edit'), validateBody(z.object({ items: z.array(line).min(1), sendToKitchen: z.boolean().optional() })), async (req, res) => {
  const r = await svc.addItems(actor(req), id(req), req.body.items, req.body.sendToKitchen ?? true);
  ok(res, { order: r.order, shortages: r.shortages });
});

orderRouter.patch('/:id/items/:itemId', authorize('orders', 'edit'), validateBody(z.object({ quantity: z.coerce.number().int().min(1).max(99) })), async (req, res) => {
  ok(res, await svc.updateItemQuantity(actor(req), id(req), String(req.params.itemId), req.body.quantity));
});

orderRouter.post('/:id/items/:itemId/cancel', authorize('orders', 'edit'), validateBody(z.object({ reason: z.string().min(3) })), async (req, res) => {
  const o = await svc.cancelItem(actor(req), id(req), String(req.params.itemId), req.body.reason);
  await audit(req, { module: 'orders', action: 'cancel_item', entityId: o._id, summary: `Cancelled item on ${o.number}: ${req.body.reason}` });
  ok(res, o);
});

orderRouter.post('/:id/send-to-kitchen', authorize('orders', 'edit'), async (req, res) => ok(res, await svc.sendToKitchen(actor(req), id(req))));

orderRouter.post('/:id/discount', authorize('pos', 'edit'),
  validateBody(z.object({ type: z.enum(['PERCENT', 'FLAT']).optional(), value: z.coerce.number().min(0).optional(), reason: z.string().optional(), coupon: z.string().optional() })),
  async (req, res) => {
    const o = await svc.applyDiscount(actor(req), id(req), req.body);
    await audit(req, { module: 'pos', action: 'discount', entityId: o._id, summary: `Discount on ${o.number}: ₹${o.discount?.amount}`, after: o.discount });
    ok(res, o);
  });

orderRouter.post('/:id/serve', authorize('orders', 'edit'), async (req, res) => ok(res, await svc.markServed(actor(req), id(req))));
orderRouter.post('/:id/complete', authorize('orders', 'edit'), async (req, res) => ok(res, await svc.completeOrder(actor(req), id(req))));

orderRouter.post('/:id/cancel', authorize('orders', 'approve'), validateBody(z.object({ reason: z.string().min(3) })), async (req, res) => {
  const o = await svc.cancelOrder(actor(req), id(req), req.body.reason);
  await audit(req, { module: 'orders', action: 'cancel', entityId: o._id, summary: `Cancelled ${o.number}: ${req.body.reason}` });
  ok(res, o);
});

orderRouter.post('/:id/transfer', authorize('tables', 'edit'), validateBody(z.object({ table: objectId() })), async (req, res) => {
  const o = await svc.transferTable(actor(req), id(req), req.body.table);
  await audit(req, { module: 'tables', action: 'transfer', entityId: o._id, summary: `${o.number} moved to ${o.tableName}` });
  ok(res, o);
});

orderRouter.post('/:id/merge', authorize('pos', 'edit'), validateBody(z.object({ orders: z.array(objectId()).min(1) })), async (req, res) => {
  const o = await svc.mergeOrders(actor(req), id(req), req.body.orders);
  await audit(req, { module: 'pos', action: 'merge', entityId: o._id, summary: `Merged ${req.body.orders.length} order(s) into ${o.number}` });
  ok(res, o);
});

orderRouter.post('/:id/split', authorize('pos', 'edit'), validateBody(z.object({ items: z.array(objectId()).min(1) })), async (req, res) => {
  const r = await svc.splitOrder(actor(req), id(req), req.body.items);
  await audit(req, { module: 'pos', action: 'split', entityId: r.src._id, summary: `Split ${r.src.number} → ${r.child.number}` });
  ok(res, { original: r.src, split: r.child });
});

orderRouter.post('/:id/delivery/assign', authorize('delivery', 'edit'), validateBody(z.object({ partner: objectId(), etaMinutes: z.coerce.number().int().min(5).max(180) })), async (req, res) => {
  const emp = await Employee.findOne({ _id: req.body.partner, branch: req.branchId });
  if (!emp) throw ApiError.badRequest('Delivery partner not found in this branch');
  ok(res, await svc.assignDelivery(actor(req), id(req), { id: String(emp._id), name: `${emp.firstName} ${emp.lastName ?? ''}`.trim() }, req.body.etaMinutes));
});

orderRouter.post('/:id/delivery/status', authorize('delivery', 'edit'), validateBody(z.object({ status: z.enum(['PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED']), notes: z.string().optional() })), async (req, res) => {
  ok(res, await svc.updateDeliveryStatus(actor(req), id(req), req.body.status, req.body.notes));
});

/* ---------------- Kitchen Display System ---------------- */
export const kitchenRouter = Router();
kitchenRouter.use(requireBranch);

kitchenRouter.get('/tickets', authorize('kitchen', 'view'), async (req, res) => {
  const f: Filter = { branch: req.branchId };
  if (req.query.status === 'history') {
    f.status = { $in: ['SERVED', 'CANCELLED'] };
    f.updatedAt = { $gte: new Date(Date.now() - 12 * 3600_000) };
    return ok(res, await KitchenTicket.find(f).sort('-updatedAt').limit(100).lean());
  }
  f.status = { $in: ['NEW', 'ACCEPTED', 'PREPARING', 'READY'] };
  const tickets = await KitchenTicket.find(f).sort({ createdAt: 1 }).lean();
  const weight = { RUSH: 0, HIGH: 1, NORMAL: 2 } as Record<string, number>;
  tickets.sort((a, b) => weight[a.priority] - weight[b.priority] || +a.createdAt - +b.createdAt);
  ok(res, tickets);
});

kitchenRouter.get('/stats', authorize('kitchen', 'view'), async (req, res) => {
  const since = new Date(); since.setHours(0, 0, 0, 0);
  const [agg] = await KitchenTicket.aggregate([
    { $match: { branch: new Types.ObjectId(req.branchId!), createdAt: { $gte: since } } },
    { $group: {
      _id: null, total: { $sum: 1 },
      ready: { $sum: { $cond: [{ $in: ['$status', ['READY', 'SERVED']] }, 1, 0] } },
      avgPrep: { $avg: { $cond: [{ $and: ['$readyAt', '$createdAt'] }, { $divide: [{ $subtract: ['$readyAt', '$createdAt'] }, 60000] }, null] } },
    } },
  ]);
  ok(res, { total: agg?.total ?? 0, completed: agg?.ready ?? 0, avgPrepMinutes: agg?.avgPrep ? Math.round(agg.avgPrep * 10) / 10 : 0 });
});

kitchenRouter.post('/tickets/:id/status', authorize('kitchen', 'edit'),
  validateBody(z.object({ status: z.enum(['ACCEPTED', 'PREPARING', 'READY', 'SERVED']), itemId: objectId().optional(), assignToMe: z.boolean().optional() })),
  async (req, res) => {
    const chef = req.body.assignToMe ? { id: req.auth!.userId, name: req.auth!.name } : undefined;
    const r = await svc.updateKot(actor(req), id(req), req.body.status, { itemId: req.body.itemId, chef });
    ok(res, r.kot);
  });

kitchenRouter.post('/tickets/:id/priority', authorize('kitchen', 'edit'), validateBody(z.object({ priority: z.enum(['NORMAL', 'HIGH', 'RUSH']) })), async (req, res) => {
  const kot = await KitchenTicket.findOneAndUpdate({ _id: id(req), branch: req.branchId }, { $set: { priority: req.body.priority } }, { returnDocument: 'after' });
  if (!kot) throw ApiError.notFound('Kitchen ticket');
  ok(res, kot);
});
