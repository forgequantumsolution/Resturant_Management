import { Router } from 'express';
import { z } from 'zod';
import { invalidate } from '../../config/redis';
import { authorize } from '../../core/auth';
import { ApiError, created, ok } from '../../core/http';
import { paginate, parseList, searchFilter } from '../../core/query';
import type { Filter } from '../../core/types';
import { objectId, validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { hashPassword } from '../auth/auth.service';
import { Session } from '../auth/session.model';
import { User } from '../auth/user.model';
import { Role } from '../roles/role.model';

const base = z.object({
  name: z.string().min(2),
  email: z.email(),
  phone: z.string().optional(),
  role: objectId(),
  branches: z.array(objectId()).default([]),
  department: objectId().optional().or(z.literal('').transform(() => undefined)),
  isActive: z.boolean().optional(),
});
const createSchema = base.extend({ password: z.string().min(8) });
const updateSchema = base.partial().extend({ password: z.string().min(8).optional().or(z.literal('').transform(() => undefined)) });

const router = Router();

async function assertRole(restaurantId: string, roleId?: string, actorRole?: string) {
  if (!roleId) return;
  const role = await Role.findOne({ _id: roleId, restaurant: restaurantId });
  if (!role) throw ApiError.badRequest('Invalid role');
  if (role.key === 'super_admin' && actorRole !== 'super_admin') throw ApiError.forbidden('Only a Super Admin can grant Super Admin');
}

router.get('/', authorize('users', 'view'), async (req, res) => {
  const p = parseList(req);
  const filter: Filter = { restaurant: req.auth!.restaurantId, ...searchFilter(p.search, ['name', 'email', 'phone']) };
  if (req.query.role) filter.role = req.query.role;
  if (req.query.branch) filter.branches = req.query.branch;
  const { items, meta } = await paginate(User, filter, p, { populate: ['role', 'branches', 'department'] });
  ok(res, items, meta);
});

router.post('/', authorize('users', 'create'), validateBody(createSchema), async (req, res) => {
  await assertRole(req.auth!.restaurantId, req.body.role, req.auth!.roleKey);
  const { password, ...rest } = req.body;
  const user = await User.create({ ...rest, restaurant: req.auth!.restaurantId, passwordHash: await hashPassword(password) });
  await audit(req, { module: 'users', action: 'create', entityId: user._id, summary: `Created user ${user.email}`, after: user.toJSON() });
  created(res, user);
});

router.patch('/:id', authorize('users', 'edit'), validateBody(updateSchema), async (req, res) => {
  const before = await User.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId }).lean();
  if (!before) throw ApiError.notFound('User');
  await assertRole(req.auth!.restaurantId, req.body.role, req.auth!.roleKey);
  const { password, ...rest } = req.body;
  const set: Filter = { ...rest };
  if (password) set.passwordHash = await hashPassword(password);
  const user = await User.findByIdAndUpdate(req.params.id, { $set: set }, { returnDocument: 'after', runValidators: true });
  if (rest.isActive === false || password) await Session.updateMany({ user: user!._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await invalidate(`auth:user:${user!._id}`);
  await audit(req, { module: 'users', action: 'update', entityId: user!._id, summary: `Updated user ${user!.email}`, before, after: user!.toJSON() });
  ok(res, user);
});

router.delete('/:id', authorize('users', 'delete'), async (req, res) => {
  if (req.params.id === req.auth!.userId) throw ApiError.badRequest('You cannot deactivate yourself');
  const user = await User.findOneAndUpdate({ _id: req.params.id, restaurant: req.auth!.restaurantId }, { $set: { isActive: false } }, { returnDocument: 'after' });
  if (!user) throw ApiError.notFound('User');
  await Session.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await invalidate(`auth:user:${user._id}`);
  await audit(req, { module: 'users', action: 'deactivate', entityId: user._id, summary: `Deactivated ${user.email}` });
  ok(res, { id: user._id });
});

export default router;
