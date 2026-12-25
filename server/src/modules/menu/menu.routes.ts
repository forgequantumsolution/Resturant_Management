import { Router } from 'express';
import { z } from 'zod';
import { authorize } from '../../core/auth';
import { crudRouter } from '../../core/crud';
import { ApiError, created, ok } from '../../core/http';
import { paginate, parseList, searchFilter } from '../../core/query';
import type { Filter } from '../../core/types';
import { objectId, validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { UNITS } from '../inventory/units';
import { Category, MenuItem } from './menu.model';
import { branchPrice, costing, isAvailable } from './menu.service';

export const categoryRouter = crudRouter({
  model: Category, module: 'menu', name: 'Category', scope: 'restaurant', defaultSort: 'sortOrder,name',
  schema: z.object({ name: z.string().min(2), description: z.string().optional(), color: z.string().optional(), sortOrder: z.coerce.number().optional(), isActive: z.boolean().optional() }),
});

const itemSchema = z.object({
  category: objectId(),
  name: z.string().min(2),
  code: z.string().optional(),
  description: z.string().optional(),
  imageUrl: z.string().optional(),
  foodType: z.enum(['VEG', 'NON_VEG', 'EGG']).default('VEG'),
  price: z.coerce.number().min(0),
  taxRate: z.coerce.number().min(0).max(40).optional().nullable(),
  prepTimeMinutes: z.coerce.number().min(1).max(240).optional(),
  variants: z.array(z.object({ name: z.string().min(1), price: z.coerce.number().min(0), recipeMultiplier: z.coerce.number().positive().default(1) })).default([]),
  addons: z.array(z.object({ name: z.string().min(1), price: z.coerce.number().min(0), ingredient: objectId().optional(), quantity: z.coerce.number().optional(), unit: z.enum(UNITS).optional() })).default([]),
  recipe: z.array(z.object({ ingredient: objectId(), quantity: z.coerce.number().positive(), unit: z.enum(UNITS) })).default([]),
  isCombo: z.boolean().default(false),
  comboItems: z.array(z.object({ item: objectId(), quantity: z.coerce.number().int().positive() })).default([]),
  branchOverrides: z.array(z.object({ branch: objectId(), price: z.coerce.number().min(0).optional().nullable(), isAvailable: z.boolean() })).default([]),
  schedule: z.object({ days: z.array(z.number().int().min(0).max(6)), from: z.string().optional(), to: z.string().optional() }).optional(),
  tags: z.array(z.string()).default([]),
  isActive: z.boolean().optional(),
});

export const menuItemRouter = Router();

menuItemRouter.get('/', authorize('menu', 'view'), async (req, res) => {
  const p = parseList(req, 'name');
  const f: Filter = { restaurant: req.auth!.restaurantId, isDeleted: { $ne: true }, ...searchFilter(p.search, ['name', 'code', 'tags']) };
  if (req.query.category) f.category = req.query.category;
  if (req.query.foodType) f.foodType = req.query.foodType;
  const { items, meta } = await paginate(MenuItem, f, p, { populate: { path: 'category', select: 'name color' } as never });
  // Attach costing so the menu list shows food cost & margin per item.
  const withCost = await Promise.all(items.map(async (i) => ({ ...i, costing: await costing(i as never, req.branchId) })));
  ok(res, withCost, meta);
});

/** Lightweight catalog for the POS: available items with branch prices, grouped by category. */
menuItemRouter.get('/pos-catalog', authorize('pos', 'view'), async (req, res) => {
  if (!req.branchId) throw ApiError.badRequest('Select a branch first');
  const [categories, items] = await Promise.all([
    Category.find({ restaurant: req.auth!.restaurantId, isActive: true }).sort('sortOrder name').lean(),
    MenuItem.find({ restaurant: req.auth!.restaurantId, isActive: true, isDeleted: { $ne: true } }).select('-priceHistory -recipe').sort('name').lean(),
  ]);
  ok(res, {
    categories,
    items: items.map((i) => ({ ...i, price: branchPrice(i, req.branchId!), available: isAvailable(i, req.branchId!) })),
  });
});

menuItemRouter.get('/:id', authorize('menu', 'view'), async (req, res) => {
  const item = await MenuItem.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId })
    .populate('category', 'name').populate('recipe.ingredient', 'name unit costPerUnit').populate('comboItems.item', 'name price').lean();
  if (!item) throw ApiError.notFound('Menu item');
  const raw = await MenuItem.findById(req.params.id).lean();
  ok(res, { ...item, costing: await costing(raw as never, req.branchId) });
});

/** Live costing preview while editing a recipe (before saving). */
menuItemRouter.post('/costing-preview', authorize('menu', 'view'), validateBody(itemSchema.pick({ price: true, recipe: true, isCombo: true, comboItems: true })), async (req, res) => {
  ok(res, await costing(req.body, req.branchId));
});

menuItemRouter.post('/', authorize('menu', 'create'), validateBody(itemSchema), async (req, res) => {
  const item = await MenuItem.create({ ...req.body, restaurant: req.auth!.restaurantId, priceHistory: [{ price: req.body.price, changedAt: new Date(), by: req.auth!.userId }] });
  await audit(req, { module: 'menu', action: 'create', entityId: item._id, summary: `Created menu item ${item.name}`, after: item });
  created(res, item);
});

menuItemRouter.patch('/:id', authorize('menu', 'edit'), validateBody(itemSchema.partial()), async (req, res) => {
  const before = await MenuItem.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId }).lean();
  if (!before) throw ApiError.notFound('Menu item');
  const update: Filter = { $set: req.body };
  // Historical prices are preserved (business rule 12).
  if (req.body.price !== undefined && req.body.price !== before.price) update.$push = { priceHistory: { price: req.body.price, changedAt: new Date(), by: req.auth!.userId } };
  const item = await MenuItem.findByIdAndUpdate(req.params.id, update, { returnDocument: 'after', runValidators: true });
  await audit(req, { module: 'menu', action: 'update', entityId: item!._id, summary: `Updated menu item ${item!.name}`, before, after: item });
  ok(res, item);
});

menuItemRouter.delete('/:id', authorize('menu', 'delete'), async (req, res) => {
  const item = await MenuItem.findOneAndUpdate({ _id: req.params.id, restaurant: req.auth!.restaurantId }, { $set: { isDeleted: true, isActive: false } });
  if (!item) throw ApiError.notFound('Menu item');
  await audit(req, { module: 'menu', action: 'delete', entityId: item._id, summary: `Deleted menu item ${item.name}` });
  ok(res, { id: item._id });
});
