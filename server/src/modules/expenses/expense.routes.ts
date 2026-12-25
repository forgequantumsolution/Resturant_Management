import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authorize, requireBranch } from '../../core/auth';
import { ApiError, created, ok } from '../../core/http';
import { dateRange, paginate, parseList, searchFilter } from '../../core/query';
import type { Filter } from '../../core/types';
import { validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { Payment } from '../billing/billing.model';
import { nextNumber } from '../common/counter.model';
import { notify } from '../notifications/notification.service';
import { SupplierPayment } from '../suppliers/supplier.model';
import { EXPENSE_CATEGORIES, Expense } from './expense.model';

const schema = z.object({
  category: z.enum(EXPENSE_CATEGORIES), title: z.string().min(2), amount: z.coerce.number().positive(), taxAmount: z.coerce.number().min(0).optional(),
  date: z.coerce.date(), paidTo: z.string().optional(), paymentMethod: z.enum(['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE']).optional(),
  reference: z.string().optional(), attachments: z.array(z.object({ name: z.string(), url: z.string() })).optional(),
  isRecurring: z.boolean().optional(), recurrence: z.object({ frequency: z.enum(['WEEKLY', 'MONTHLY']) }).optional(), notes: z.string().optional(),
});

export const expenseRouter = Router();
expenseRouter.use(requireBranch);

expenseRouter.get('/', authorize('expenses', 'view'), async (req, res) => {
  const p = parseList(req, '-date');
  const f: Filter = { branch: req.branchId, ...searchFilter(p.search, ['title', 'paidTo', 'number']) };
  if (req.query.category) f.category = req.query.category;
  if (req.query.status) f.status = req.query.status;
  if (p.from || p.to) f.date = { ...(p.from && { $gte: p.from }), ...(p.to && { $lte: p.to }) };
  const { items, meta } = await paginate(Expense, f, p, { populate: [{ path: 'createdBy', select: 'name' }, { path: 'approvedBy', select: 'name' }] as never });
  ok(res, items, meta);
});

expenseRouter.get('/summary', authorize('expenses', 'view'), async (req, res) => {
  const { from, to } = dateRange({ range: 'month', ...(req.query as Record<string, string>) });
  const rows = await Expense.aggregate([
    { $match: { branch: new Types.ObjectId(req.branchId), status: { $in: ['APPROVED', 'PAID'] }, date: { $gte: from, $lte: to } } },
    { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { total: -1 } },
  ]);
  const pending = await Expense.aggregate([{ $match: { branch: new Types.ObjectId(req.branchId), status: 'PENDING' } }, { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }]);
  ok(res, { byCategory: rows, total: rows.reduce((a, r) => a + r.total, 0), pending: pending[0] ?? { total: 0, count: 0 } });
});

expenseRouter.post('/', authorize('expenses', 'create'), validateBody(schema), async (req, res) => {
  const e = await Expense.create({
    ...req.body, restaurant: req.auth!.restaurantId, branch: req.branchId, createdBy: req.auth!.userId,
    number: await nextNumber(`EXP:${req.branchId}`, 'EXP'),
    recurrence: req.body.isRecurring && req.body.recurrence ? { frequency: req.body.recurrence.frequency, nextDate: nextDate(req.body.date, req.body.recurrence.frequency) } : undefined,
  });
  await audit(req, { module: 'expenses', action: 'create', entityId: e._id, summary: `${e.number} ${e.category} ₹${e.amount}`, after: e });
  await notify({ restaurant: req.auth!.restaurantId, branch: req.branchId, module: 'expenses', title: `Expense ${e.number} awaits approval`, message: `${e.title} · ₹${e.amount}`, link: '/expenses' });
  created(res, e);
});

export function nextDate(d: Date, f: 'WEEKLY' | 'MONTHLY') {
  const n = new Date(d);
  if (f === 'WEEKLY') n.setDate(n.getDate() + 7); else n.setMonth(n.getMonth() + 1);
  return n;
}

expenseRouter.patch('/:id', authorize('expenses', 'edit'), validateBody(schema.partial()), async (req, res) => {
  const before = await Expense.findOne({ _id: req.params.id, branch: req.branchId }).lean();
  if (!before) throw ApiError.notFound('Expense');
  if (before.status !== 'PENDING' && before.status !== 'REJECTED') throw ApiError.badRequest('Approved expenses cannot be edited');
  const e = await Expense.findByIdAndUpdate(req.params.id, { $set: { ...req.body, status: 'PENDING' } }, { returnDocument: 'after' });
  await audit(req, { module: 'expenses', action: 'update', entityId: e!._id, summary: `Updated ${e!.number}`, before, after: e });
  ok(res, e);
});

expenseRouter.post('/:id/review', authorize('expenses', 'approve'), validateBody(z.object({ approve: z.boolean(), reason: z.string().optional() })), async (req, res) => {
  const e = await Expense.findOne({ _id: req.params.id, branch: req.branchId });
  if (!e || e.status !== 'PENDING') throw ApiError.badRequest('Expense is not pending approval');
  if (String(e.createdBy) === req.auth!.userId && !['super_admin', 'owner'].includes(req.auth!.roleKey)) throw ApiError.forbidden('You cannot approve your own expense');
  e.status = req.body.approve ? 'APPROVED' : 'REJECTED';
  e.approvedBy = req.auth!.userId as never; e.approvedAt = new Date();
  if (!req.body.approve) e.rejectionReason = req.body.reason;
  await e.save();
  await audit(req, { module: 'expenses', action: req.body.approve ? 'approve' : 'reject', entityId: e._id, summary: `${e.number} ${e.status}` });
  await notify({ restaurant: req.auth!.restaurantId, branch: req.branchId, user: String(e.createdBy), module: 'expenses', type: req.body.approve ? 'success' : 'danger', title: `${e.number} ${e.status.toLowerCase()}`, link: '/expenses' });
  ok(res, e);
});

expenseRouter.post('/:id/pay', authorize('expenses', 'approve'), validateBody(z.object({ reference: z.string().optional() })), async (req, res) => {
  const e = await Expense.findOneAndUpdate({ _id: req.params.id, branch: req.branchId, status: 'APPROVED' }, { $set: { status: 'PAID', paidAt: new Date(), reference: req.body.reference } }, { returnDocument: 'after' });
  if (!e) throw ApiError.badRequest('Only approved expenses can be paid');
  await audit(req, { module: 'expenses', action: 'pay', entityId: e._id, summary: `${e.number} paid` });
  ok(res, e);
});

expenseRouter.delete('/:id', authorize('expenses', 'delete'), async (req, res) => {
  const e = await Expense.findOne({ _id: req.params.id, branch: req.branchId });
  if (!e) throw ApiError.notFound('Expense');
  if (e.status === 'PAID') throw ApiError.badRequest('Paid expenses cannot be deleted');
  await e.deleteOne();
  await audit(req, { module: 'expenses', action: 'delete', entityId: e._id, summary: `Deleted ${e.number}`, before: e });
  ok(res, { id: e._id });
});

/** Daily cash book: opening balance carried from prior cash movements, then today's in/out lines. */
expenseRouter.get('/cash-book', authorize('expenses', 'view'), async (req, res) => {
  const day = req.query.date ? new Date(String(req.query.date)) : new Date();
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const end = new Date(start.getTime() + 86400_000 - 1);
  const branch = new Types.ObjectId(req.branchId);
  const cashIn = (from: Date | null, to: Date) => Payment.aggregate([
    { $match: { branch, method: 'CASH', createdAt: { ...(from && { $gte: from }), $lte: to } } }, { $group: { _id: null, t: { $sum: '$amount' } } }]);
  const expOut = (from: Date | null, to: Date) => Expense.aggregate([
    { $match: { branch, paymentMethod: 'CASH', status: 'PAID', paidAt: { ...(from && { $gte: from }), $lte: to } } }, { $group: { _id: null, t: { $sum: '$amount' } } }]);
  const supOut = (from: Date | null, to: Date) => SupplierPayment.aggregate([
    { $match: { branch, method: 'CASH', paidAt: { ...(from && { $gte: from }), $lte: to } } }, { $group: { _id: null, t: { $sum: '$amount' } } }]);
  const before = new Date(start.getTime() - 1);
  const [ci, eo, so] = await Promise.all([cashIn(null, before), expOut(null, before), supOut(null, before)]);
  const opening = (ci[0]?.t ?? 0) - (eo[0]?.t ?? 0) - (so[0]?.t ?? 0);

  const [payments, expenses, supplierPays] = await Promise.all([
    Payment.find({ branch, method: 'CASH', createdAt: { $gte: start, $lte: end } }).populate('invoice', 'number').lean(),
    Expense.find({ branch, paymentMethod: 'CASH', status: 'PAID', paidAt: { $gte: start, $lte: end } }).lean(),
    SupplierPayment.find({ branch, method: 'CASH', paidAt: { $gte: start, $lte: end } }).populate('supplier', 'name').lean(),
  ]);
  const lines = [
    ...payments.map((p) => ({ at: p.createdAt, type: p.amount >= 0 ? 'IN' : 'OUT', source: p.kind === 'REFUND' ? 'Refund' : 'Sale', ref: (p.invoice as unknown as { number: string })?.number, amount: Math.abs(p.amount) })),
    ...expenses.map((e) => ({ at: e.paidAt, type: 'OUT', source: `Expense · ${e.category}`, ref: `${e.number} ${e.title}`, amount: e.amount })),
    ...supplierPays.map((s) => ({ at: s.paidAt, type: 'OUT', source: 'Supplier payment', ref: (s.supplier as unknown as { name: string })?.name, amount: s.amount })),
  ].sort((a, b) => +new Date(a.at!) - +new Date(b.at!));
  const inflow = lines.filter((l) => l.type === 'IN').reduce((a, l) => a + l.amount, 0);
  const outflow = lines.filter((l) => l.type === 'OUT').reduce((a, l) => a + l.amount, 0);
  ok(res, { date: start, opening: Math.round(opening * 100) / 100, inflow, outflow, closing: Math.round((opening + inflow - outflow) * 100) / 100, lines });
});
