import { Router } from 'express';
import { can } from '../../core/auth';
import { ok } from '../../core/http';
import type { Module } from '../../core/permissions';
import type { Filter } from '../../core/types';
import { Notification } from './notification.model';

export const notificationRouter = Router();

/** A user sees personal notifications plus branch ones for modules they can view. */
function visible(req: Express.Request): Filter {
  const ctx = req.auth!;
  const modules = ['inventory', 'kitchen', 'orders', 'pos', 'purchases', 'reservations', 'expenses', 'attendance', 'suppliers', 'payroll'].filter((m) => can(ctx, m as Module, 'view'));
  return { $or: [{ user: ctx.userId }, { user: null, branch: req.branchId, module: { $in: modules } }] };
}

notificationRouter.get('/', async (req, res) => {
  const items = await Notification.find(visible(req)).sort('-createdAt').limit(Number(req.query.limit) || 30).lean();
  const unread = await Notification.countDocuments({ ...visible(req), readBy: { $ne: req.auth!.userId } });
  ok(res, items.map((n) => ({ ...n, read: n.readBy?.some((u) => String(u) === req.auth!.userId) })), { unread });
});

notificationRouter.post('/read-all', async (req, res) => {
  await Notification.updateMany({ ...visible(req), readBy: { $ne: req.auth!.userId } }, { $addToSet: { readBy: req.auth!.userId } });
  ok(res, { ok: true });
});

notificationRouter.post('/:id/read', async (req, res) => {
  await Notification.updateOne({ _id: req.params.id }, { $addToSet: { readBy: req.auth!.userId } });
  ok(res, { ok: true });
});
