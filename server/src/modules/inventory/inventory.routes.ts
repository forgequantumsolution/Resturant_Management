import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { withTransaction } from '../../config/db';
import { authorize, requireBranch } from '../../core/auth';
import { crudRouter } from '../../core/crud';
import { ApiError, created, ok } from '../../core/http';
import { escapeRegex, paginate, parseList } from '../../core/query';
import type { Filter } from '../../core/types';
import { objectId, qty, validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { Ingredient, MOVEMENT_TYPES, Stock, StockAudit, StockBatch, StockMovement } from './inventory.model';
import * as svc from './inventory.service';
import * as purchaseSvc from '../purchases/purchase.service';
import { BARCODE_PATTERN } from './barcode';
import { UNITS } from './units';

const oid = (s: string) => new Types.ObjectId(s);

export const ingredientRouter = Router();
ingredientRouter.get('/categories', authorize('inventory', 'view'), async (req, res) => {
  ok(res, await Ingredient.distinct('category', { restaurant: req.auth!.restaurantId }));
});
ingredientRouter.post('/:id/barcodes', authorize('inventory', 'edit'),
  validateBody(z.object({
    code: z.string().trim().regex(BARCODE_PATTERN, 'Barcode must be 4–48 letters, digits or - . /').optional(),
    packQty: z.coerce.number().positive('Pack size must be more than 0'),
    label: z.string().trim().max(60).optional(),
  })),
  async (req, res) => {
    const ing = await svc.addBarcode(req.auth!.restaurantId, String(req.params.id), req.body);
    await audit(req, { module: 'inventory', action: 'barcode_add', entityId: ing._id, summary: `Barcode ${ing.barcodes.at(-1)?.code} linked to ${ing.name} (${req.body.packQty} ${ing.unit})` });
    created(res, ing);
  });
ingredientRouter.delete('/:id/barcodes/:code', authorize('inventory', 'edit'), async (req, res) => {
  const ing = await svc.removeBarcode(req.auth!.restaurantId, String(req.params.id), String(req.params.code));
  await audit(req, { module: 'inventory', action: 'barcode_remove', entityId: ing._id, summary: `Barcode ${req.params.code} removed from ${ing.name}` });
  ok(res, ing);
});
crudRouter({
  model: Ingredient, module: 'inventory', name: 'Ingredient', scope: 'restaurant', defaultSort: 'name',
  searchFields: ['name', 'sku', 'category', 'barcodes.code'], filterKeys: ['category', 'isActive'], populate: 'preferredSupplier',
  schema: z.object({
    name: z.string().min(2), sku: z.string().optional(), category: z.string().min(2), unit: z.enum(UNITS),
    costPerUnit: z.coerce.number().min(0), isPerishable: z.boolean().optional(), shelfLifeDays: z.coerce.number().optional(),
    defaultMinLevel: z.coerce.number().min(0).optional(), defaultReorderLevel: z.coerce.number().min(0).optional(),
    defaultMaxLevel: z.coerce.number().min(0).optional(), preferredSupplier: objectId().optional(), isActive: z.boolean().optional(),
  }),
}, ingredientRouter);

export const inventoryRouter = Router();
inventoryRouter.use(requireBranch);

/** Stock position for every ingredient in the branch, including ones never stocked. */
inventoryRouter.get('/stock', authorize('inventory', 'view'), async (req, res) => {
  const branch = oid(req.branchId!);
  const match: Filter = { restaurant: oid(req.auth!.restaurantId), isActive: true };
  if (req.query.category) match.category = req.query.category;
  if (req.query.search) match.name = new RegExp(escapeRegex(String(req.query.search)), 'i');
  const rows = await Ingredient.aggregate([
    { $match: match },
    { $lookup: { from: 'inventory', let: { id: '$_id' }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$ingredient', '$$id'] }, { $eq: ['$branch', branch] }] } } }], as: 'stock' } },
    { $unwind: { path: '$stock', preserveNullAndEmptyArrays: true } },
    {
      $project: {
        name: 1, sku: 1, category: 1, unit: 1, costPerUnit: 1, isPerishable: 1,
        quantity: { $ifNull: ['$stock.quantity', 0] },
        avgCost: { $ifNull: ['$stock.avgCost', '$costPerUnit'] },
        minLevel: { $ifNull: ['$stock.minLevel', '$defaultMinLevel'] },
        reorderLevel: { $ifNull: ['$stock.reorderLevel', '$defaultReorderLevel'] },
        maxLevel: { $ifNull: ['$stock.maxLevel', '$defaultMaxLevel'] },
        lastMovementAt: '$stock.lastMovementAt',
      },
    },
    { $addFields: {
      value: { $round: [{ $multiply: [{ $max: ['$quantity', 0] }, '$avgCost'] }, 2] },
      status: { $switch: { branches: [
        { case: { $lte: ['$quantity', 0] }, then: 'OUT' },
        { case: { $lte: ['$quantity', '$reorderLevel'] }, then: 'LOW' },
        { case: { $and: [{ $gt: ['$maxLevel', 0] }, { $gt: ['$quantity', '$maxLevel'] }] }, then: 'OVER' },
      ], default: 'OK' } },
    } },
    ...(req.query.status ? [{ $match: { status: String(req.query.status) } }] : []),
    { $sort: { name: 1 } },
  ]);
  ok(res, rows);
});

inventoryRouter.get('/summary', authorize('inventory', 'view'), async (req, res) => {
  const branch = oid(req.branchId!);
  const [agg] = await Stock.aggregate([
    { $match: { branch } },
    { $group: {
      _id: null,
      value: { $sum: { $multiply: [{ $max: ['$quantity', 0] }, '$avgCost'] } },
      low: { $sum: { $cond: [{ $and: [{ $gt: ['$quantity', 0] }, { $lte: ['$quantity', '$reorderLevel'] }] }, 1, 0] } },
      out: { $sum: { $cond: [{ $lte: ['$quantity', 0] }, 1, 0] } },
      items: { $sum: 1 },
    } },
  ]);
  const soon = new Date(Date.now() + 7 * 86400_000);
  const expiring = await StockBatch.countDocuments({ branch, remainingQty: { $gt: 0 }, expiryDate: { $lte: soon } });
  const wastage = await StockMovement.aggregate([
    { $match: { branch, type: { $in: ['WASTAGE', 'DAMAGE', 'EXPIRED'] }, createdAt: { $gte: new Date(Date.now() - 30 * 86400_000) } } },
    { $group: { _id: null, value: { $sum: { $abs: '$value' } } } },
  ]);
  ok(res, { value: Math.round((agg?.value ?? 0) * 100) / 100, low: agg?.low ?? 0, out: agg?.out ?? 0, items: agg?.items ?? 0, expiringSoon: expiring, wastage30d: wastage[0]?.value ?? 0 });
});

inventoryRouter.patch('/stock/:ingredientId/levels', authorize('inventory', 'edit'),
  validateBody(z.object({ minLevel: z.coerce.number().min(0), reorderLevel: z.coerce.number().min(0), maxLevel: z.coerce.number().min(0) })),
  async (req, res) => {
    const s = await Stock.findOneAndUpdate(
      { branch: req.branchId, ingredient: req.params.ingredientId },
      { $set: req.body, $setOnInsert: { restaurant: req.auth!.restaurantId, quantity: 0 } },
      { returnDocument: 'after', upsert: true },
    );
    ok(res, s);
  });

const movementSchema = z.object({
  ingredient: objectId(),
  type: z.enum(['OPENING', 'ADJUSTMENT', 'WASTAGE', 'DAMAGE', 'EXPIRED']),
  quantity: z.coerce.number().refine((n) => n !== 0, 'Quantity cannot be zero'),
  unitCost: z.coerce.number().min(0).optional(),
  reason: z.string().min(3, 'Give a reason'),
  batchNo: z.string().optional(),
  expiryDate: z.coerce.date().optional(),
});

inventoryRouter.post('/movements', authorize('inventory', 'create'), validateBody(movementSchema), async (req, res) => {
  const actor = { restaurant: req.auth!.restaurantId, branch: req.branchId!, user: req.auth!.userId };
  const r = await withTransaction(async (session) => {
    const out = await svc.manualMovement(actor, req.body, session);
    await audit(req, { module: 'inventory', action: req.body.type.toLowerCase(), entityId: req.body.ingredient, summary: `${req.body.type} ${req.body.quantity} – ${req.body.reason}`, after: out?.movement }, session);
    return out;
  });
  await svc.checkLowStock(actor.restaurant, actor.branch, [req.body.ingredient]);
  created(res, r?.movement);
});

inventoryRouter.get('/movements', authorize('inventory', 'view'), async (req, res) => {
  const p = parseList(req);
  const f: Filter = { branch: req.branchId };
  if (req.query.ingredient) f.ingredient = req.query.ingredient;
  if (req.query.type && MOVEMENT_TYPES.includes(req.query.type as never)) f.type = req.query.type;
  if (p.from || p.to) f.createdAt = { ...(p.from && { $gte: p.from }), ...(p.to && { $lte: p.to }) };
  const { items, meta } = await paginate(StockMovement, f, p, { populate: [{ path: 'ingredient', select: 'name unit' }, { path: 'user', select: 'name' }] as never });
  ok(res, items, meta);
});

inventoryRouter.post('/transfers', authorize('inventory', 'create'),
  validateBody(z.object({ toBranch: objectId(), notes: z.string().optional(), items: z.array(z.object({ ingredient: objectId(), quantity: qty() })).min(1) })),
  async (req, res) => {
    if (!req.auth!.allBranches && !req.auth!.branchIds.includes(req.body.toBranch)) throw ApiError.forbidden('No access to destination branch');
    const actor = { restaurant: req.auth!.restaurantId, branch: req.branchId!, user: req.auth!.userId };
    const r = await withTransaction(async (session) => {
      const out = await svc.transferStock(actor, req.body, session);
      await audit(req, { module: 'inventory', action: 'transfer', summary: `Stock transfer ${out.reference}`, after: req.body }, session);
      return out;
    });
    await svc.checkLowStock(actor.restaurant, actor.branch, req.body.items.map((i: { ingredient: string }) => i.ingredient));
    created(res, r);
  });

inventoryRouter.get('/audits', authorize('inventory', 'view'), async (req, res) => {
  const p = parseList(req);
  const { items, meta } = await paginate(StockAudit, { branch: req.branchId }, p, { populate: { path: 'user', select: 'name' } as never });
  ok(res, items, meta);
});

inventoryRouter.post('/audits', authorize('inventory', 'approve'),
  validateBody(z.object({ notes: z.string().optional(), counts: z.array(z.object({ ingredient: objectId(), countedQty: z.coerce.number().min(0) })).min(1) })),
  async (req, res) => {
    const actor = { restaurant: req.auth!.restaurantId, branch: req.branchId!, user: req.auth!.userId };
    const doc = await withTransaction(async (session) => {
      const d = await svc.reconcile(actor, req.body.counts, req.body.notes, session);
      await audit(req, { module: 'inventory', action: 'audit', entityId: d._id, summary: `Stock audit ${d.number}, variance ${d.totalVarianceValue}` }, session);
      return d;
    });
    created(res, doc);
  });

inventoryRouter.get('/batches', authorize('inventory', 'view'), async (req, res) => {
  const f: Filter = { branch: req.branchId, remainingQty: { $gt: 0 } };
  if (req.query.expiringDays) f.expiryDate = { $lte: new Date(Date.now() + Number(req.query.expiringDays) * 86400_000) };
  if (req.query.ingredient) f.ingredient = req.query.ingredient;
  ok(res, await StockBatch.find(f).populate('ingredient', 'name unit').sort({ expiryDate: 1 }).limit(500).lean());
});

/** Scan lookup: barcode, SKU or batch label → ingredient, pack size and the branch stock picture. */
inventoryRouter.get('/scan', authorize('inventory', 'view'), async (req, res) => {
  const code = String(req.query.code ?? '').trim();
  if (!code) throw ApiError.badRequest('Scan or type a barcode');
  const r = await svc.resolveScan(req.auth!.restaurantId, req.branchId!, code);
  if (!r) throw new ApiError(404, `No ingredient or batch has barcode ${code.toUpperCase()}`, "BARCODE_UNKNOWN");
  ok(res, r);
});

/** Batch lot label: ensures the batch has a barcode and returns it for printing. */
inventoryRouter.post('/batches/:id/label', authorize('inventory', 'print'), async (req, res) => {
  ok(res, await svc.ensureBatchBarcode(req.branchId!, String(req.params.id)));
});

/** Scan-and-receive without a prior PO. Skips the approval step, so it needs purchase approval rights (rule 9). */
inventoryRouter.post('/receive', authorize('purchases', 'create'), authorize('purchases', 'approve'),
  validateBody(z.object({
    supplier: objectId(),
    notes: z.string().trim().max(500).optional(),
    invoice: z.object({ number: z.string().trim().min(1), date: z.coerce.date(), amount: z.coerce.number().positive().optional() }).optional(),
    items: z.array(z.object({
      ingredient: objectId(), quantity: qty(), unitPrice: z.coerce.number().min(0), taxRate: z.coerce.number().min(0).max(28).optional(),
      batchNo: z.string().trim().max(40).optional(), expiryDate: z.coerce.date().optional(),
      rejectedQty: z.coerce.number().min(0).optional(), qcNotes: z.string().trim().max(200).optional(),
    })).min(1, 'Scan at least one item'),
  })),
  async (req, res) => {
    const actor = { restaurant: req.auth!.restaurantId, branch: req.branchId!, user: req.auth!.userId };
    const started = new Date();
    const r = await withTransaction(async (session) => {
      const out = await purchaseSvc.directReceipt(actor, req.body, session);
      await audit(req, { module: 'purchases', action: 'direct_receipt', entityId: out.po._id, summary: `Direct receipt ${out.grn.number} on ${out.po.number}: ${out.grn.items.length} line(s), ₹${out.grn.totalValue}`, after: { po: out.po.number, grn: out.grn.number } }, session);
      return out;
    });
    const batches = await StockBatch.find({ branch: req.branchId, createdAt: { $gte: started }, batchNo: { $in: r.grn.items.map((i) => i.batchNo ?? r.grn.number) }, ingredient: { $in: r.grn.items.map((i) => String(i.ingredient)) } } as Filter).populate('ingredient', 'name unit').sort({ createdAt: 1 }).lean();
    created(res, { po: r.po, grn: r.grn, batches });
  });
