import { Router } from 'express';
import { authorize } from '../../core/auth';
import { ok } from '../../core/http';
import { paginate, parseList, searchFilter } from '../../core/query';
import type { Filter } from '../../core/types';
import { ActivityLog } from './activityLog.model';

export const activityRouter = Router();
activityRouter.get('/', authorize('activityLogs', 'view'), async (req, res) => {
  const p = parseList(req);
  const f: Filter = { restaurant: req.auth!.restaurantId, ...searchFilter(p.search, ['summary', 'userName', 'entityId']) };
  if (req.branchId && req.query.allBranches !== 'true') f.$and = [{ $or: [{ branch: req.branchId }, { branch: null }] }];
  for (const k of ['module', 'action', 'user']) if (req.query[k]) f[k] = req.query[k];
  if (p.from || p.to) f.createdAt = { ...(p.from && { $gte: p.from }), ...(p.to && { $lte: p.to }) };
  const { items, meta } = await paginate(ActivityLog, f, p);
  ok(res, items, meta);
});
activityRouter.get('/modules', authorize('activityLogs', 'view'), async (req, res) => ok(res, await ActivityLog.distinct('module', { restaurant: req.auth!.restaurantId })));
