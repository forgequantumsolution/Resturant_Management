import { Router, type Request } from 'express';
import { z } from 'zod';
import { withTransaction } from '../../config/db';
import { authorize, requireBranch } from '../../core/auth';
import { crudRouter } from '../../core/crud';
import { ApiError, ok } from '../../core/http';
import { paginate, parseList, searchFilter } from '../../core/query';
import type { Filter } from '../../core/types';
import { validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { Branch, Restaurant } from '../org/org.model';
import type { Actor } from '../orders/order.service';
import { Coupon, Invoice, Payment, PAYMENT_METHODS } from './billing.model';
import * as svc from './billing.service';
import { streamInvoicePdf } from './invoice.pdf';

const actor = (req: Request): Actor => ({ restaurant: req.auth!.restaurantId, branch: req.branchId!, user: req.auth!.userId });
const id = (req: Request) => String(req.params.id);

export const billingRouter = Router();
billingRouter.use(requireBranch);

billingRouter.post('/orders/:id/invoice', authorize('pos', 'create'), async (req, res) => {
  const { invoice } = await withTransaction((s) => svc.generateInvoice(actor(req), id(req), s));
  ok(res, invoice);
});

const paymentSchema = z.object({
  method: z.enum(PAYMENT_METHODS), amount: z.coerce.number().positive(), tendered: z.coerce.number().optional(),
  reference: z.string().optional(), idempotencyKey: z.string().min(8),
});

billingRouter.post('/orders/:id/pay', authorize('pos', 'create'), validateBody(z.object({ payments: z.array(paymentSchema).min(1) })), async (req, res) => {
  const r = await svc.settle(actor(req), id(req), req.body.payments);
  await audit(req, { module: 'pos', action: 'payment', entityId: r.invoice._id, summary: `${r.invoice.number}: ${r.payments.map((p) => `${p.method} ₹${p.amount}`).join(', ')}` });
  ok(res, { invoice: r.invoice, order: r.order, payments: r.payments });
});

billingRouter.get('/invoices', authorize('orders', 'view'), async (req, res) => {
  const p = parseList(req);
  const f: Filter = { branch: req.branchId, ...searchFilter(p.search, ['number', 'orderNumber', 'customerName', 'customerPhone']) };
  if (req.query.status) f.status = req.query.status;
  if (p.from || p.to) f.createdAt = { ...(p.from && { $gte: p.from }), ...(p.to && { $lte: p.to }) };
  const { items, meta } = await paginate(Invoice, f, p);
  ok(res, items, meta);
});

billingRouter.get('/invoices/:id', authorize('orders', 'view'), async (req, res) => {
  const inv = await Invoice.findOne({ _id: id(req), branch: req.branchId }).lean();
  if (!inv) throw ApiError.notFound('Invoice');
  const [payments, branch, restaurant] = await Promise.all([
    Payment.find({ invoice: inv._id }).populate('user', 'name').sort('createdAt').lean(),
    Branch.findById(inv.branch).lean(), Restaurant.findById(inv.restaurant).lean(),
  ]);
  ok(res, { ...inv, payments, branch, restaurant });
});

billingRouter.get('/invoices/:id/pdf', authorize('orders', 'print'), async (req, res) => {
  const inv = await Invoice.findOneAndUpdate({ _id: id(req), branch: req.branchId }, { $inc: { printCount: 1 } }, { returnDocument: 'after' }).lean();
  if (!inv) throw ApiError.notFound('Invoice');
  const [branch, restaurant] = await Promise.all([Branch.findById(inv.branch).lean(), Restaurant.findById(inv.restaurant).lean()]);
  streamInvoicePdf(res, inv as never, branch as never, restaurant?.name ?? 'Restaurant');
});

billingRouter.post('/invoices/:id/refund', authorize('orders', 'approve'),
  validateBody(z.object({ amount: z.coerce.number().positive(), method: z.enum(PAYMENT_METHODS), reason: z.string().min(3), idempotencyKey: z.string().min(8) })),
  async (req, res) => {
    const pay = await svc.refund(actor(req), id(req), req.body);
    await audit(req, { module: 'orders', action: 'refund', entityId: id(req), summary: `Refund ₹${req.body.amount} (${req.body.reason})`, after: pay });
    ok(res, pay);
  });

billingRouter.get('/payments', authorize('orders', 'view'), async (req, res) => {
  const p = parseList(req);
  const f: Filter = { branch: req.branchId };
  if (req.query.method) f.method = req.query.method;
  if (req.query.kind) f.kind = req.query.kind;
  if (p.from || p.to) f.createdAt = { ...(p.from && { $gte: p.from }), ...(p.to && { $lte: p.to }) };
  const { items, meta } = await paginate(Payment, f, p, { populate: [{ path: 'invoice', select: 'number orderNumber' }, { path: 'user', select: 'name' }] as never });
  ok(res, items, meta);
});

export const couponRouter = crudRouter({
  model: Coupon, module: 'coupons', name: 'Coupon', scope: 'restaurant', searchFields: ['code', 'description'], filterKeys: ['isActive'],
  schema: z.object({
    code: z.string().min(3).max(20).transform((s) => s.toUpperCase()), description: z.string().optional(), type: z.enum(['PERCENT', 'FLAT']),
    value: z.coerce.number().positive(), minOrderValue: z.coerce.number().min(0).optional(), maxDiscount: z.coerce.number().positive().optional(),
    validFrom: z.coerce.date().optional(), validTo: z.coerce.date().optional(), usageLimit: z.coerce.number().int().positive().optional(), isActive: z.boolean().optional(),
  }),
});
