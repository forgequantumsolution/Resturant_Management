import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authorize } from '../../core/auth';
import { crudRouter } from '../../core/crud';
import { ApiError, created, ok } from '../../core/http';
import { sendEmail, sendSms } from '../../core/mailer';
import { paginate, parseList } from '../../core/query';
import type { Filter } from '../../core/types';
import { objectId, validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { Order } from '../orders/order.model';
import { Campaign, Customer, Feedback, LoyaltyTransaction } from './customer.model';

export const customerRouter = Router();

/** Segment definitions used by analytics and campaigns. */
function segmentFilter(segment: string): Filter {
  const d90 = new Date(Date.now() - 90 * 86400_000), d30 = new Date(Date.now() - 30 * 86400_000);
  switch (segment) {
    case 'NEW': return { createdAt: { $gte: d30 } };
    case 'REGULAR': return { visits: { $gte: 3 } };
    case 'VIP': return { tier: { $in: ['GOLD', 'PLATINUM'] } };
    case 'LAPSED': return { lastVisitAt: { $lt: d90 } };
    case 'BIRTHDAY_MONTH': return { $expr: { $eq: [{ $month: '$birthday' }, new Date().getMonth() + 1] } };
    default: return {};
  }
}

customerRouter.get('/analytics', authorize('customers', 'view'), async (req, res) => {
  const r = new Types.ObjectId(req.auth!.restaurantId);
  const [tiers, totals, top] = await Promise.all([
    Customer.aggregate([{ $match: { restaurant: r } }, { $group: { _id: '$tier', count: { $sum: 1 } } }]),
    Customer.aggregate([{ $match: { restaurant: r } }, { $group: { _id: null, total: { $sum: 1 }, repeat: { $sum: { $cond: [{ $gte: ['$visits', 2] }, 1, 0] } }, avgSpend: { $avg: '$totalSpent' }, points: { $sum: '$loyaltyPoints' } } }]),
    Customer.find({ restaurant: r }).sort('-totalSpent').limit(5).select('name phone totalSpent visits tier').lean(),
  ]);
  const t = totals[0] ?? { total: 0, repeat: 0, avgSpend: 0, points: 0 };
  const fb = await Feedback.aggregate([{ $match: { restaurant: r } }, { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }]);
  ok(res, { tiers, total: t.total, repeatRate: t.total ? Math.round((t.repeat / t.total) * 1000) / 10 : 0, avgSpend: Math.round(t.avgSpend ?? 0), outstandingPoints: t.points, top, rating: fb[0]?.avg ? Math.round(fb[0].avg * 10) / 10 : null, reviews: fb[0]?.count ?? 0 });
});

customerRouter.get('/birthdays', authorize('customers', 'view'), async (req, res) => {
  const days = Number(req.query.days) || 7;
  const all = await Customer.find({ restaurant: req.auth!.restaurantId, birthday: { $ne: null } }).select('name phone birthday tier').lean();
  const now = new Date();
  ok(res, all.filter((c) => {
    const b = new Date(c.birthday!); const next = new Date(now.getFullYear(), b.getMonth(), b.getDate());
    if (next < new Date(now.getFullYear(), now.getMonth(), now.getDate())) next.setFullYear(now.getFullYear() + 1);
    return (next.getTime() - now.getTime()) / 86400_000 <= days;
  }));
});

customerRouter.get('/lookup', authorize('customers', 'view'), async (req, res) => {
  const phone = String(req.query.phone ?? '');
  if (phone.length < 4) return ok(res, []);
  ok(res, await Customer.find({ restaurant: req.auth!.restaurantId, phone: new RegExp(`^${phone.replace(/\D/g, '')}`) }).limit(8).select('name phone tier loyaltyPoints addresses').lean());
});

customerRouter.get('/feedback/list', authorize('customers', 'view'), async (req, res) => {
  const p = parseList(req);
  const { items, meta } = await paginate(Feedback, { restaurant: req.auth!.restaurantId }, p, { populate: { path: 'customer', select: 'name phone' } as never });
  ok(res, items, meta);
});

customerRouter.post('/feedback', authorize('customers', 'create'),
  validateBody(z.object({ customer: objectId().optional(), order: objectId().optional(), rating: z.coerce.number().int().min(1).max(5), food: z.coerce.number().int().min(1).max(5).optional(), service: z.coerce.number().int().min(1).max(5).optional(), ambience: z.coerce.number().int().min(1).max(5).optional(), comment: z.string().optional() })),
  async (req, res) => created(res, await Feedback.create({ ...req.body, restaurant: req.auth!.restaurantId, branch: req.branchId })));

customerRouter.get('/campaigns/list', authorize('customers', 'view'), async (req, res) => {
  ok(res, await Campaign.find({ restaurant: req.auth!.restaurantId }).sort('-createdAt').limit(50).populate('user', 'name').lean());
});

customerRouter.post('/campaigns', authorize('customers', 'approve'),
  validateBody(z.object({ name: z.string().min(3), channel: z.enum(['SMS', 'EMAIL']), segment: z.enum(['ALL', 'NEW', 'REGULAR', 'VIP', 'LAPSED', 'BIRTHDAY_MONTH']), message: z.string().min(10).max(480), couponCode: z.string().optional() })),
  async (req, res) => {
    const targets = await Customer.find({ restaurant: req.auth!.restaurantId, marketingOptIn: true, isActive: true, ...segmentFilter(req.body.segment) }).select('name phone email').lean();
    for (const c of targets) {
      const text = req.body.message.replace('{name}', c.name);
      if (req.body.channel === 'SMS') await sendSms(c.phone, text);
      else if (c.email) await sendEmail(c.email, req.body.name, `<p>${text}</p>`);
    }
    const camp = await Campaign.create({ ...req.body, restaurant: req.auth!.restaurantId, recipients: targets.length, user: req.auth!.userId });
    await audit(req, { module: 'customers', action: 'campaign', entityId: camp._id, summary: `Campaign "${camp.name}" sent to ${targets.length}` });
    created(res, camp);
  });

customerRouter.get('/:id/profile', authorize('customers', 'view'), async (req, res) => {
  const c = await Customer.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId }).lean();
  if (!c) throw ApiError.notFound('Customer');
  const [orders, loyalty, feedback, favourites] = await Promise.all([
    Order.find({ customer: c._id }).select('number type status grandTotal createdAt tableName').sort('-createdAt').limit(20).lean(),
    LoyaltyTransaction.find({ customer: c._id }).sort('-createdAt').limit(20).lean(),
    Feedback.find({ customer: c._id }).sort('-createdAt').limit(10).lean(),
    Order.aggregate([{ $match: { customer: c._id, status: 'COMPLETED' } }, { $unwind: '$items' }, { $group: { _id: '$items.name', qty: { $sum: '$items.quantity' } } }, { $sort: { qty: -1 } }, { $limit: 5 }]),
  ]);
  ok(res, { customer: c, orders, loyalty, feedback, favourites });
});

customerRouter.post('/:id/loyalty', authorize('customers', 'approve'), validateBody(z.object({ points: z.coerce.number().int().refine((n) => n !== 0), note: z.string().min(3) })), async (req, res) => {
  const c = await Customer.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId });
  if (!c) throw ApiError.notFound('Customer');
  if (c.loyaltyPoints + req.body.points < 0) throw ApiError.badRequest('Balance cannot go negative');
  c.loyaltyPoints += req.body.points;
  await c.save();
  await LoyaltyTransaction.create({ restaurant: c.restaurant, branch: req.branchId, customer: c._id, type: 'ADJUST', points: req.body.points, balanceAfter: c.loyaltyPoints, note: req.body.note, user: req.auth!.userId });
  await audit(req, { module: 'customers', action: 'loyalty_adjust', entityId: c._id, summary: `${req.body.points} points: ${req.body.note}` });
  ok(res, c);
});

customerRouter.get('/', authorize('customers', 'view'), async (req, res, next) => {
  if (!req.query.segment) return next();
  const p = parseList(req, '-totalSpent');
  const { items, meta } = await paginate(Customer, { restaurant: req.auth!.restaurantId, ...segmentFilter(String(req.query.segment)) }, p);
  ok(res, items, meta);
});

crudRouter({
  model: Customer, module: 'customers', name: 'Customer', scope: 'restaurant', searchFields: ['name', 'phone', 'email'], filterKeys: ['tier'],
  schema: z.object({
    name: z.string().min(2), phone: z.string().min(10).max(15), email: z.string().optional(), birthday: z.coerce.date().optional(), anniversary: z.coerce.date().optional(),
    addresses: z.array(z.object({ label: z.string().default('Home'), line: z.string(), city: z.string().optional(), pincode: z.string().optional(), landmark: z.string().optional() })).optional(),
    preferences: z.string().optional(), allergies: z.string().optional(), tags: z.array(z.string()).optional(), marketingOptIn: z.boolean().optional(), isActive: z.boolean().optional(),
  }),
}, customerRouter);
