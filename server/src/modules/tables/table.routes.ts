import { Router } from 'express';
import { z } from 'zod';
import { authorize, requireBranch } from '../../core/auth';
import { crudRouter } from '../../core/crud';
import { ApiError, created, ok } from '../../core/http';
import { emitToBranch } from '../../core/socket';
import { paginate, parseList, searchFilter } from '../../core/query';
import type { Filter } from '../../core/types';
import { objectId, validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { nextNumber } from '../common/counter.model';
import { Customer } from '../customers/customer.model';
import { notify } from '../notifications/notification.service';
import { Order } from '../orders/order.model';
import { RESERVATION_STATUS, Reservation, TABLE_STATUS, Table } from './table.model';

export const tableRouter = Router();
tableRouter.use(requireBranch);

/** Floor view: tables with their live order summary and today's upcoming reservation. */
tableRouter.get('/floor', authorize('tables', 'view'), async (req, res) => {
  const tables = await Table.find({ branch: req.branchId, isActive: true }).sort('area name').lean();
  const orderIds = tables.map((t) => t.currentOrder).filter(Boolean);
  const start = new Date(); const end = new Date(Date.now() + 3 * 3600_000);
  const [orders, reservations] = await Promise.all([
    Order.find({ _id: { $in: orderIds } }).select('number status grandTotal paymentStatus guests createdAt items.status').lean(),
    Reservation.find({ branch: req.branchId, table: { $ne: null }, status: { $in: ['CONFIRMED', 'PENDING'] }, reservedAt: { $gte: new Date(start.getTime() - 30 * 60_000), $lte: end } }).select('name guests reservedAt table').lean(),
  ]);
  ok(res, tables.map((t) => {
    const o = orders.find((x) => String(x._id) === String(t.currentOrder));
    return {
      ...t,
      order: o && { _id: o._id, number: o.number, status: o.status, grandTotal: o.grandTotal, paymentStatus: o.paymentStatus, guests: o.guests, since: o.createdAt, ready: o.items.filter((i) => i.status === 'READY').length },
      upcoming: reservations.find((r) => String(r.table) === String(t._id)),
    };
  }));
});

tableRouter.post('/:id/status', authorize('tables', 'edit'), validateBody(z.object({ status: z.enum(TABLE_STATUS) })), async (req, res) => {
  const t = await Table.findOne({ _id: req.params.id, branch: req.branchId });
  if (!t) throw ApiError.notFound('Table');
  if (t.currentOrder && req.body.status !== 'OCCUPIED') throw ApiError.conflict('Close or move the open order first');
  if (!t.currentOrder && req.body.status === 'OCCUPIED') throw ApiError.badRequest('Start an order to occupy a table');
  t.status = req.body.status;
  if (req.body.status === 'AVAILABLE') t.mergedInto = undefined;
  await t.save();
  emitToBranch(req.branchId, 'table:updated', { _id: t._id, status: t.status });
  ok(res, t);
});

tableRouter.patch('/layout', authorize('tables', 'edit'), validateBody(z.object({ positions: z.array(z.object({ id: objectId(), x: z.number(), y: z.number() })) })), async (req, res) => {
  await Table.bulkWrite(req.body.positions.map((p: { id: string; x: number; y: number }) => ({ updateOne: { filter: { _id: p.id, branch: req.branchId }, update: { $set: { position: { x: p.x, y: p.y } } } } })));
  ok(res, { saved: req.body.positions.length });
});

crudRouter({
  model: Table, module: 'tables', name: 'Table', scope: 'branch', defaultSort: 'area,name', filterKeys: ['area', 'status'],
  schema: z.object({
    name: z.string().min(1), area: z.string().min(1).default('Main Hall'), capacity: z.coerce.number().int().min(1).max(30),
    shape: z.enum(['square', 'round', 'rect']).optional(), position: z.object({ x: z.number(), y: z.number() }).optional(), isActive: z.boolean().optional(),
  }),
}, tableRouter);

/* ---------------- Reservations & waitlist ---------------- */
const reservationSchema = z.object({
  name: z.string().min(2), phone: z.string().min(10).max(15), email: z.string().optional(),
  guests: z.coerce.number().int().min(1).max(50), reservedAt: z.coerce.date(), durationMinutes: z.coerce.number().int().min(15).max(300).optional(),
  table: objectId().optional().nullable(), status: z.enum(['WAITLIST', 'PENDING', 'CONFIRMED']).optional(),
  source: z.enum(['PHONE', 'WALK_IN', 'ONLINE', 'APP']).optional(), occasion: z.string().optional(), notes: z.string().optional(),
  quotedWaitMinutes: z.coerce.number().optional(),
});

export const reservationRouter = Router();
reservationRouter.use(requireBranch);

async function assertNoClash(branch: string, table: string | null | undefined, at: Date, duration: number, excludeId?: string) {
  if (!table) return;
  const from = new Date(at.getTime() - 180 * 60_000), to = new Date(at.getTime() + duration * 60_000);
  const others = await Reservation.find({ branch, table, _id: { $ne: excludeId }, status: { $in: ['PENDING', 'CONFIRMED', 'SEATED'] }, reservedAt: { $gte: from, $lt: to } }).lean();
  const clash = others.find((r) => r.reservedAt.getTime() + (r.durationMinutes ?? 90) * 60_000 > at.getTime());
  if (clash) throw ApiError.conflict(`Table is already reserved for ${clash.name} at ${clash.reservedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`);
}

reservationRouter.get('/', authorize('reservations', 'view'), async (req, res) => {
  const p = parseList(req, 'reservedAt');
  const f: Filter = { branch: req.branchId, ...searchFilter(p.search, ['name', 'phone', 'number']) };
  if (req.query.status && RESERVATION_STATUS.includes(req.query.status as never)) f.status = req.query.status;
  if (p.from || p.to) f.reservedAt = { ...(p.from && { $gte: p.from }), ...(p.to && { $lte: p.to }) };
  const { items, meta } = await paginate(Reservation, f, p, { populate: { path: 'table', select: 'name capacity area' } as never });
  ok(res, items, meta);
});

reservationRouter.post('/', authorize('reservations', 'create'), validateBody(reservationSchema), async (req, res) => {
  await assertNoClash(req.branchId!, req.body.table, req.body.reservedAt, req.body.durationMinutes ?? 90);
  const customer = await Customer.findOneAndUpdate(
    { restaurant: req.auth!.restaurantId, phone: req.body.phone },
    { $setOnInsert: { name: req.body.name, email: req.body.email } }, { upsert: true, returnDocument: 'after' },
  );
  const r = await Reservation.create({ ...req.body, customer: customer._id, restaurant: req.auth!.restaurantId, branch: req.branchId, number: await nextNumber(`RSV:${req.branchId}`, 'RSV', undefined, 5), createdBy: req.auth!.userId });
  if (r.table && r.status === 'CONFIRMED' && r.reservedAt.getTime() - Date.now() < 60 * 60_000) {
    await Table.updateOne({ _id: r.table, status: 'AVAILABLE' }, { $set: { status: 'RESERVED' } });
  }
  await audit(req, { module: 'reservations', action: 'create', entityId: r._id, summary: `Reservation ${r.number} for ${r.name} (${r.guests})` });
  await notify({ restaurant: req.auth!.restaurantId, branch: req.branchId, module: 'reservations', title: r.status === 'WAITLIST' ? `${r.name} joined the waitlist` : `New reservation: ${r.name}`, message: `${r.guests} guests · ${r.reservedAt.toLocaleString('en-IN')}`, link: '/reservations' });
  emitToBranch(req.branchId, 'reservation:updated', r);
  emitToBranch(req.branchId, 'table:updated', {});
  created(res, r);
});

reservationRouter.patch('/:id', authorize('reservations', 'edit'), validateBody(reservationSchema.partial()), async (req, res) => {
  const before = await Reservation.findOne({ _id: req.params.id, branch: req.branchId });
  if (!before) throw ApiError.notFound('Reservation');
  await assertNoClash(req.branchId!, req.body.table ?? (before.table ? String(before.table) : null), req.body.reservedAt ?? before.reservedAt, req.body.durationMinutes ?? before.durationMinutes ?? 90, String(before._id));
  const r = await Reservation.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after' });
  emitToBranch(req.branchId, 'reservation:updated', r);
  ok(res, r);
});

reservationRouter.post('/:id/status', authorize('reservations', 'edit'),
  validateBody(z.object({ status: z.enum(['CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']), table: objectId().optional(), reason: z.string().optional() })),
  async (req, res) => {
    const r = await Reservation.findOne({ _id: req.params.id, branch: req.branchId });
    if (!r) throw ApiError.notFound('Reservation');
    if (['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(r.status)) throw ApiError.badRequest(`Reservation already ${r.status.toLowerCase()}`);
    if (req.body.table) r.table = req.body.table;
    r.status = req.body.status;
    if (req.body.status === 'SEATED') {
      if (!r.table) throw ApiError.badRequest('Assign a table to seat the guests');
      r.seatedAt = new Date();
      await Table.updateOne({ _id: r.table, currentOrder: null, status: { $in: ['AVAILABLE', 'RESERVED'] } }, { $set: { status: 'OCCUPIED' } });
    }
    if (req.body.status === 'CANCELLED') r.cancelledReason = req.body.reason;
    await r.save();
    // A table held for this reservation is released when it is cancelled or a no-show.
    if (r.table && ['CANCELLED', 'NO_SHOW'].includes(r.status)) await Table.updateOne({ _id: r.table, status: 'RESERVED' }, { $set: { status: 'AVAILABLE' } });
    if (r.table && r.status === 'CONFIRMED') await Table.updateOne({ _id: r.table, status: 'AVAILABLE' }, { $set: { status: 'RESERVED' } });
    await audit(req, { module: 'reservations', action: req.body.status.toLowerCase(), entityId: r._id, summary: `${r.number} → ${r.status}` });
    emitToBranch(req.branchId, 'reservation:updated', r);
    emitToBranch(req.branchId, 'table:updated', {});
    ok(res, r);
  });

/** Suggests the smallest free table that fits the party (table assignment helper). */
reservationRouter.get('/suggest-table', authorize('reservations', 'view'), async (req, res) => {
  const guests = Number(req.query.guests) || 2;
  const at = req.query.at ? new Date(String(req.query.at)) : new Date();
  const tables = await Table.find({ branch: req.branchId, isActive: true, capacity: { $gte: guests }, status: { $ne: 'OUT_OF_SERVICE' } }).sort('capacity').lean();
  for (const t of tables) {
    try { await assertNoClash(req.branchId!, String(t._id), at, 90); } catch { continue; }
    if (Math.abs(at.getTime() - Date.now()) < 30 * 60_000 && t.currentOrder) continue;
    return ok(res, t);
  }
  ok(res, null);
});
