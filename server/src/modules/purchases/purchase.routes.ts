import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { withTransaction } from '../../config/db';
import { authorize, requireBranch } from '../../core/auth';
import { crudRouter } from '../../core/crud';
import { ApiError, created, ok } from '../../core/http';
import { paginate, parseList, searchFilter } from '../../core/query';
import type { Filter } from '../../core/types';
import { objectId, qty, validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { nextNumber } from '../common/counter.model';
import { checkLowStock } from '../inventory/inventory.service';
import { notify } from '../notifications/notification.service';
import { Supplier, SupplierPayment } from '../suppliers/supplier.model';
import { GoodsReceivedNote, PO_STATUS, PurchaseOrder, PurchaseReturn } from './purchase.model';
import * as svc from './purchase.service';

/* ---------------- Suppliers ---------------- */
export const supplierRouter = Router();

supplierRouter.get('/:id/statement', authorize('suppliers', 'view'), async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId }).populate('products.ingredient', 'name unit').lean();
  if (!supplier) throw ApiError.notFound('Supplier');
  const [orders, payments, perf] = await Promise.all([
    PurchaseOrder.find({ supplier: supplier._id }).select('number status grandTotal invoice paidAmount paymentStatus createdAt expectedDate').sort('-createdAt').limit(50).lean(),
    SupplierPayment.find({ supplier: supplier._id }).sort('-paidAt').limit(50).lean(),
    GoodsReceivedNote.aggregate([
      { $match: { supplier: supplier._id } },
      { $lookup: { from: 'purchaseOrders', localField: 'purchaseOrder', foreignField: '_id', as: 'po' } },
      { $unwind: '$po' },
      { $unwind: '$items' },
      { $group: {
        _id: null, deliveries: { $addToSet: '$_id' }, received: { $sum: '$items.receivedQty' }, accepted: { $sum: '$items.acceptedQty' },
        onTime: { $addToSet: { $cond: [{ $or: [{ $not: ['$po.expectedDate'] }, { $lte: ['$createdAt', { $add: ['$po.expectedDate', 86400000] }] }] }, '$_id', null] } },
      } },
    ]),
  ]);
  const p = perf[0];
  const deliveries = p?.deliveries.length ?? 0;
  ok(res, {
    supplier, orders, payments,
    performance: {
      deliveries,
      acceptanceRate: p?.received ? Math.round((p.accepted / p.received) * 1000) / 10 : null,
      onTimeRate: deliveries ? Math.round(((p.onTime.filter(Boolean).length) / deliveries) * 1000) / 10 : null,
      totalPurchased: orders.reduce((a, o) => a + (o.invoice?.amount ?? 0), 0),
    },
  });
});

supplierRouter.post('/payments', authorize('suppliers', 'approve'),
  validateBody(z.object({ supplier: objectId(), purchaseOrder: objectId().optional(), amount: z.coerce.number().positive(), method: z.enum(['CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'CARD']), reference: z.string().optional(), notes: z.string().optional() })),
  async (req, res) => {
    const actor = { restaurant: req.auth!.restaurantId, branch: req.branchId!, user: req.auth!.userId };
    const payment = await withTransaction(async (s) => {
      const p = await svc.paySupplier(actor, req.body, s);
      await audit(req, { module: 'suppliers', action: 'payment', entityId: p._id, summary: `Paid ${p.amount} to supplier (${p.number})`, after: p }, s);
      return p;
    });
    created(res, payment);
  });

supplierRouter.get('/payments/list', authorize('suppliers', 'view'), async (req, res) => {
  const p = parseList(req, '-paidAt');
  const f: Filter = { restaurant: req.auth!.restaurantId };
  if (req.query.supplier) f.supplier = req.query.supplier;
  const { items, meta } = await paginate(SupplierPayment, f, p, { populate: [{ path: 'supplier', select: 'name' }, { path: 'purchaseOrder', select: 'number' }] as never });
  ok(res, items, meta);
});

crudRouter({
  model: Supplier, module: 'suppliers', name: 'Supplier', scope: 'restaurant', defaultSort: 'name',
  searchFields: ['name', 'code', 'phone', 'contactPerson', 'gstin'], filterKeys: ['isActive'],
  schema: z.object({
    name: z.string().min(2), code: z.string().optional(), contactPerson: z.string().optional(), phone: z.string().min(6),
    email: z.string().optional(), address: z.string().optional(), gstin: z.string().optional(),
    paymentTermsDays: z.coerce.number().int().min(0).max(180).optional(), bankDetails: z.string().optional(),
    rating: z.coerce.number().min(0).max(5).optional(), isActive: z.boolean().optional(),
    products: z.array(z.object({ ingredient: objectId(), price: z.coerce.number().min(0), leadTimeDays: z.coerce.number().optional() })).optional(),
  }),
}, supplierRouter);

/* ---------------- Purchase orders ---------------- */
const itemsSchema = z.array(z.object({ ingredient: objectId(), quantity: qty(), unitPrice: z.coerce.number().min(0), taxRate: z.coerce.number().min(0).max(28).default(0) })).min(1);
const poSchema = z.object({ supplier: objectId(), expectedDate: z.coerce.date().optional(), notes: z.string().optional(), items: itemsSchema, submit: z.boolean().optional() });

export const purchaseRouter = Router();
purchaseRouter.use(requireBranch);
const actorOf = (req: Express.Request) => ({ restaurant: req.auth!.restaurantId, branch: req.branchId!, user: req.auth!.userId });

purchaseRouter.get('/', authorize('purchases', 'view'), async (req, res) => {
  const p = parseList(req);
  const f: Filter = { branch: req.branchId, ...searchFilter(p.search, ['number']) };
  if (req.query.status && PO_STATUS.includes(req.query.status as never)) f.status = req.query.status;
  if (req.query.supplier) f.supplier = req.query.supplier;
  if (req.query.paymentStatus) f.paymentStatus = req.query.paymentStatus;
  const { items, meta } = await paginate(PurchaseOrder, f, p, { populate: [{ path: 'supplier', select: 'name' }, { path: 'requestedBy', select: 'name' }] as never });
  ok(res, items, meta);
});

purchaseRouter.get('/stats', authorize('purchases', 'view'), async (req, res) => {
  const rows = await PurchaseOrder.aggregate([
    { $match: { branch: new Types.ObjectId(req.branchId) } },
    { $group: { _id: '$status', count: { $sum: 1 }, value: { $sum: '$grandTotal' } } },
  ]);
  ok(res, rows);
});

purchaseRouter.get('/:id', authorize('purchases', 'view'), async (req, res) => {
  const po = await PurchaseOrder.findOne({ _id: req.params.id, branch: req.branchId })
    .populate('supplier').populate('requestedBy approvedBy', 'name').populate('timeline.by', 'name').lean();
  if (!po) throw ApiError.notFound('Purchase order');
  const [grns, returns, payments] = await Promise.all([
    GoodsReceivedNote.find({ purchaseOrder: po._id }).populate('receivedBy', 'name').sort('-createdAt').lean(),
    PurchaseReturn.find({ purchaseOrder: po._id }).sort('-createdAt').lean(),
    SupplierPayment.find({ purchaseOrder: po._id }).sort('-paidAt').lean(),
  ]);
  ok(res, { ...po, grns, returns, payments });
});

purchaseRouter.post('/', authorize('purchases', 'create'), validateBody(poSchema), async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.body.supplier, restaurant: req.auth!.restaurantId, isActive: true });
  if (!supplier) throw ApiError.badRequest('Every purchase must be linked to an active supplier');
  const built = await svc.buildItems(req.body.items);
  const status = req.body.submit ? 'PENDING_APPROVAL' : 'DRAFT';
  const po = await PurchaseOrder.create({
    ...req.body, ...built, status, restaurant: req.auth!.restaurantId, branch: req.branchId,
    number: await nextNumber(`PO:${req.branchId}`, 'PO'), requestedBy: req.auth!.userId,
    timeline: [{ status, at: new Date(), by: req.auth!.userId }],
  });
  await audit(req, { module: 'purchases', action: 'create', entityId: po._id, summary: `Created ${po.number}`, after: po });
  if (status === 'PENDING_APPROVAL') await notify({ restaurant: req.auth!.restaurantId, branch: req.branchId, module: 'purchases', type: 'info', title: `${po.number} awaits approval`, message: `${supplier.name} · ₹${po.grandTotal}`, link: `/purchases/${po._id}` });
  created(res, po);
});

purchaseRouter.patch('/:id', authorize('purchases', 'edit'), validateBody(poSchema.partial()), async (req, res) => {
  const po = await PurchaseOrder.findOne({ _id: req.params.id, branch: req.branchId });
  if (!po) throw ApiError.notFound('Purchase order');
  if (!['DRAFT', 'REJECTED'].includes(po.status)) throw ApiError.badRequest('Only draft orders can be edited');
  const before = po.toObject();
  if (req.body.items) Object.assign(po, await svc.buildItems(req.body.items));
  if (req.body.supplier) po.supplier = req.body.supplier;
  if (req.body.expectedDate) po.expectedDate = req.body.expectedDate;
  if (req.body.notes !== undefined) po.notes = req.body.notes;
  await po.save();
  await audit(req, { module: 'purchases', action: 'update', entityId: po._id, summary: `Updated ${po.number}`, before, after: po });
  ok(res, po);
});

const ACTION_PERMISSION: Record<string, 'edit' | 'approve'> = { submit: 'edit', approve: 'approve', reject: 'approve', order: 'edit', cancel: 'approve', close: 'edit', reopen: 'edit' };
const ACTION_STATUS: Record<string, string> = { submit: 'PENDING_APPROVAL', approve: 'APPROVED', reject: 'REJECTED', order: 'ORDERED', cancel: 'CANCELLED', close: 'CLOSED', reopen: 'DRAFT' };

for (const action of Object.keys(ACTION_STATUS)) {
  purchaseRouter.post(`/:id/${action}`, authorize('purchases', ACTION_PERMISSION[action]), validateBody(z.object({ note: z.string().optional() })), async (req, res) => {
    const po = await svc.transition(String(req.params.id), actorOf(req), ACTION_STATUS[action], req.body.note);
    await audit(req, { module: 'purchases', action, entityId: po._id, summary: `${po.number} → ${po.status}`, after: { status: po.status, note: req.body.note } });
    if (['APPROVED', 'REJECTED'].includes(po.status)) {
      await notify({ restaurant: req.auth!.restaurantId, branch: req.branchId, user: String(po.requestedBy), module: 'purchases', type: po.status === 'APPROVED' ? 'success' : 'danger', title: `${po.number} ${po.status.toLowerCase()}`, message: req.body.note, link: `/purchases/${po._id}` });
    }
    ok(res, po);
  });
}

purchaseRouter.post('/:id/receive', authorize('purchases', 'create'),
  validateBody(z.object({
    notes: z.string().optional(),
    items: z.array(z.object({ ingredient: objectId(), receivedQty: z.coerce.number().min(0), acceptedQty: z.coerce.number().min(0), batchNo: z.string().optional(), expiryDate: z.coerce.date().optional(), qcNotes: z.string().optional() })).min(1),
  })),
  async (req, res) => {
    const r = await withTransaction(async (s) => {
      const out = await svc.receiveGoods(String(req.params.id), actorOf(req), req.body, s);
      await audit(req, { module: 'purchases', action: 'receive', entityId: out.po._id, summary: `${out.grn.number} received for ${out.po.number} (QC ${out.grn.qcStatus})`, after: out.grn }, s);
      return out;
    });
    await checkLowStock(req.auth!.restaurantId, req.branchId!, req.body.items.map((i: { ingredient: string }) => i.ingredient));
    created(res, r.grn);
  });

purchaseRouter.post('/:id/invoice', authorize('purchases', 'approve'),
  validateBody(z.object({ number: z.string().min(1), date: z.coerce.date(), amount: z.coerce.number().positive() })),
  async (req, res) => {
    const po = await withTransaction(async (s) => {
      const out = await svc.recordInvoice(String(req.params.id), actorOf(req), req.body, s);
      await audit(req, { module: 'purchases', action: 'invoice', entityId: out._id, summary: `Supplier invoice ${req.body.number} on ${out.number}`, after: out.invoice }, s);
      return out;
    });
    ok(res, po);
  });

purchaseRouter.post('/:id/return', authorize('purchases', 'approve'),
  validateBody(z.object({ reason: z.string().min(3), items: z.array(z.object({ ingredient: objectId(), quantity: qty() })).min(1) })),
  async (req, res) => {
    const doc = await withTransaction(async (s) => {
      const out = await svc.returnGoods(String(req.params.id), actorOf(req), req.body, s);
      await audit(req, { module: 'purchases', action: 'return', entityId: out._id, summary: `Purchase return ${out.number}`, after: out }, s);
      return out;
    });
    created(res, doc);
  });
