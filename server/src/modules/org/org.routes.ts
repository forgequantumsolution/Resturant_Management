import { Router } from 'express';
import { z } from 'zod';
import { authorize } from '../../core/auth';
import { crudRouter } from '../../core/crud';
import { ApiError, created, ok } from '../../core/http';
import { validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { Branch, Department, Restaurant } from './org.model';

const restaurantSchema = z.object({
  name: z.string().min(2), legalName: z.string().optional(), gstin: z.string().optional(), pan: z.string().optional(),
  email: z.string().optional(), phone: z.string().optional(), address: z.string().optional(), currency: z.string().optional(), logoUrl: z.string().optional(),
});

const settingsSchema = z.object({
  currency: z.string(), currencySymbol: z.string(), taxInclusive: z.boolean(),
  taxes: z.array(z.object({ name: z.string().min(1), rate: z.coerce.number().min(0).max(50) })),
  serviceChargePercent: z.coerce.number().min(0).max(30), serviceChargeOnTypes: z.array(z.enum(['DINE_IN', 'TAKEAWAY', 'DELIVERY'])),
  deliveryCharge: z.coerce.number().min(0), packagingCharge: z.coerce.number().min(0),
  deductStockAt: z.enum(['PREPARING', 'COMPLETED']), reverseStockOnCancel: z.boolean(), blockOrderOnShortage: z.boolean(), allowNegativeStock: z.boolean(), requireTableForDineIn: z.boolean().optional(),
  loyaltyEarnPer100: z.coerce.number().min(0), loyaltyPointValue: z.coerce.number().min(0), kdsDelayMinutes: z.coerce.number().min(1),
  invoiceFooter: z.string(), lateGraceMinutes: z.coerce.number().min(0),
}).partial();

const branchSchema = z.object({
  name: z.string().min(2), code: z.string().min(2).max(10), phone: z.string().optional(), email: z.string().optional(),
  address: z.string().optional(), city: z.string().optional(), gstin: z.string().optional(),
  openingTime: z.string().regex(/^\d{2}:\d{2}$/).optional(), closingTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  isActive: z.boolean().optional(),
});

export const restaurantRouter = Router();
restaurantRouter.get('/', async (req, res) => ok(res, await Restaurant.findById(req.auth!.restaurantId).lean()));
restaurantRouter.patch('/', authorize('settings', 'edit'), validateBody(restaurantSchema.partial()), async (req, res) => {
  const before = await Restaurant.findById(req.auth!.restaurantId).lean();
  const r = await Restaurant.findByIdAndUpdate(req.auth!.restaurantId, { $set: req.body }, { returnDocument: 'after' });
  await audit(req, { module: 'settings', action: 'update', entityId: r!._id, summary: 'Updated restaurant profile', before, after: r });
  ok(res, r);
});

export const branchRouter = Router();
branchRouter.get('/', authorize('branches', 'view'), async (req, res) => ok(res, await Branch.find({ restaurant: req.auth!.restaurantId }).sort('name').lean()));
branchRouter.post('/', authorize('branches', 'create'), validateBody(branchSchema), async (req, res) => {
  const b = await Branch.create({ ...req.body, restaurant: req.auth!.restaurantId });
  await audit(req, { module: 'branches', action: 'create', entityId: b._id, summary: `Created branch ${b.name}`, after: b });
  created(res, b);
});
branchRouter.patch('/:id', authorize('branches', 'edit'), validateBody(branchSchema.partial()), async (req, res) => {
  const before = await Branch.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId }).lean();
  if (!before) throw ApiError.notFound('Branch');
  const b = await Branch.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after', runValidators: true });
  await audit(req, { module: 'branches', action: 'update', entityId: b!._id, summary: `Updated branch ${b!.name}`, before, after: b });
  ok(res, b);
});
// Branch-specific operating settings (tax, service charge, inventory rules)
branchRouter.patch('/:id/settings', authorize('settings', 'edit'), validateBody(settingsSchema), async (req, res) => {
  const before = await Branch.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId }).lean();
  if (!before) throw ApiError.notFound('Branch');
  const set = Object.fromEntries(Object.entries(req.body).map(([k, v]) => [`settings.${k}`, v]));
  const b = await Branch.findByIdAndUpdate(req.params.id, { $set: set }, { returnDocument: 'after', runValidators: true });
  await audit(req, { module: 'settings', action: 'update', entityId: b!._id, summary: `Updated settings for ${b!.name}`, before: before.settings, after: b!.settings });
  ok(res, b);
});

export const departmentRouter = crudRouter({
  model: Department, module: 'departments', name: 'Department', scope: 'restaurant', defaultSort: 'name',
  schema: z.object({ name: z.string().min(2), description: z.string().optional(), isActive: z.boolean().optional() }),
});
