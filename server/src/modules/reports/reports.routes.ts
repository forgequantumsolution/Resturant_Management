import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize, can } from '../../core/auth';
import { ApiError, ok } from '../../core/http';
import { dateRange } from '../../core/query';
import { cached } from '../../config/redis';
import { dashboard } from './dashboard.service';
import { ymd } from '../hr/hr.service';
import { sendCsv, sendPdf, sendXlsx } from './export';
import { REPORTS, branchNames } from './reports.service';
import { KitchenTicket, Order } from '../orders/order.model';
import { Reservation } from '../tables/table.model';
import { Stock } from '../inventory/inventory.model';
import { PurchaseOrder } from '../purchases/purchase.model';
import { Expense } from '../expenses/expense.model';

/** Branch filter: the active branch, or every permitted branch when `branch=all`. */
function branchScope(req: Express.Request & { query: Record<string, unknown> }) {
  const ctx = req.auth!;
  if (req.query.branch === 'all') {
    if (ctx.allBranches) return null; // resolved to all restaurant branches by caller
    return ctx.branchIds;
  }
  const b = (req.query.branch as string) || req.branchId;
  if (!b) throw ApiError.badRequest('Select a branch');
  if (!ctx.allBranches && !ctx.branchIds.includes(b)) throw ApiError.forbidden('No access to this branch');
  return [b];
}

async function resolveBranches(req: Express.Request & { query: Record<string, unknown> }) {
  const scoped = branchScope(req);
  if (scoped) return scoped;
  return [...(await branchNames(new Types.ObjectId(req.auth!.restaurantId))).keys()];
}

export const reportRouter = Router();

reportRouter.get('/dashboard', authorize('dashboard', 'view'), async (req, res) => {
  const q = req.query as Record<string, string>;
  const { from, to } = dateRange(q.range || q.from ? q : { range: 'today' });
  const branches = await resolveBranches(req);
  // Short cache keeps the dashboard snappy under frequent socket-driven refreshes.
  const data = await cached(`dash:${branches.join(',')}:${from!.getTime()}:${to!.getTime()}`, 15, () => dashboard(branches, from!, to!));
  ok(res, data);
});

/** Live counts for the sidebar badges. Each count is returned only when the user may open that module. */
reportRouter.get('/nav-counts', async (req, res) => {
  const a = req.auth!;
  const branch = req.branchId;
  if (!branch) return ok(res, {});
  const b = new Types.ObjectId(branch);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 86400000);
  const jobs: Record<string, () => Promise<number>> = {};
  if (can(a, 'orders', 'view')) jobs.orders = () => Order.countDocuments({ branch: b, status: { $in: ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED'] } });
  if (can(a, 'kitchen', 'view')) jobs.kitchen = () => KitchenTicket.countDocuments({ branch: b, status: { $in: ['NEW', 'ACCEPTED', 'PREPARING'] } });
  if (can(a, 'reservations', 'view')) jobs.reservations = () => Reservation.countDocuments({ branch: b, reservedAt: { $gte: start, $lt: end }, status: { $in: ['PENDING', 'CONFIRMED', 'WAITLIST'] } });
  if (can(a, 'inventory', 'view')) jobs.inventory = () => Stock.countDocuments({ branch: b, $expr: { $lte: ['$quantity', '$reorderLevel'] } });
  if (can(a, 'purchases', 'approve')) jobs.purchases = () => PurchaseOrder.countDocuments({ branch: b, status: 'PENDING_APPROVAL' });
  if (can(a, 'expenses', 'approve')) jobs.expenses = () => Expense.countDocuments({ branch: b, status: 'PENDING' });
  const keys = Object.keys(jobs);
  const values = await cached(`nav:${branch}:${keys.join(',')}`, 10, () => Promise.all(keys.map((k) => jobs[k]())));
  ok(res, Object.fromEntries(keys.map((k, i) => [k, values[i]])));
});

reportRouter.get('/catalog', authorize('reports', 'view'), (_req, res) => ok(res, Object.entries(REPORTS).map(([key, r]) => ({ key, title: r.title }))));

reportRouter.get('/:key', authorize('reports', 'view'), async (req, res) => {
  const def = REPORTS[String(req.params.key)];
  if (!def) throw ApiError.notFound('Report');
  const q = req.query as Record<string, string>;
  const { from, to } = dateRange(q.range || q.from ? q : { range: 'month' });
  const branches = (await resolveBranches(req)).map((b) => new Types.ObjectId(b));
  const restaurant = new Types.ObjectId(req.auth!.restaurantId);
  const report = await def.run({ restaurant, branches, from: from!, to: to!, groupBy: q.groupBy, branchNames: await branchNames(restaurant) });

  const format = q.format ?? 'json';
  if (format === 'json') return ok(res, report);
  if (!can(req.auth, 'reports', 'export')) throw ApiError.forbidden('Missing permission: reports.export');
  const filename = `${req.params.key}-${ymd(from!)}_${ymd(to!)}`;
  const subtitle = `${from!.toLocaleDateString('en-IN')} – ${to!.toLocaleDateString('en-IN')} · ${branches.length} branch(es) · generated ${new Date().toLocaleString('en-IN')}`;
  if (format === 'csv') return sendCsv(res, report, filename);
  if (format === 'xlsx') return sendXlsx(res, report, filename, subtitle);
  if (format === 'pdf') return sendPdf(res, report, filename, subtitle);
  throw ApiError.badRequest('format must be json, csv, xlsx or pdf');
});
