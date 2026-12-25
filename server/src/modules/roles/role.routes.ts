import { Router } from 'express';
import { z } from 'zod';
import { invalidate } from '../../config/redis';
import { authorize } from '../../core/auth';
import { ApiError, created, ok } from '../../core/http';
import { ACTIONS, MODULES } from '../../core/permissions';
import { validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { User } from '../auth/user.model';
import { Role } from './role.model';

const permissions = z.record(z.enum(MODULES), z.array(z.enum(ACTIONS)));
const roleSchema = z.object({
  name: z.string().min(2),
  key: z.string().regex(/^[a-z_]+$/, 'lowercase letters and underscores').optional(),
  description: z.string().optional(),
  permissions,
  allBranches: z.boolean().optional(),
});

const router = Router();

router.get('/catalog', (_req, res) => ok(res, { modules: MODULES, actions: ACTIONS }));

router.get('/', authorize('roles', 'view'), async (req, res) => {
  const roles = await Role.find({ restaurant: req.auth!.restaurantId }).sort('name').lean();
  const counts = await User.aggregate([{ $match: { role: { $in: roles.map((r) => r._id) } } }, { $group: { _id: '$role', n: { $sum: 1 } } }]);
  const map = new Map(counts.map((c) => [String(c._id), c.n]));
  ok(res, roles.map((r) => ({ ...r, userCount: map.get(String(r._id)) ?? 0 })));
});

router.post('/', authorize('roles', 'create'), validateBody(roleSchema), async (req, res) => {
  const key = req.body.key ?? req.body.name.toLowerCase().replace(/[^a-z]+/g, '_');
  const role = await Role.create({ ...req.body, key, restaurant: req.auth!.restaurantId });
  await audit(req, { module: 'roles', action: 'create', entityId: role._id, summary: `Created role ${role.name}`, after: role });
  created(res, role);
});

router.patch('/:id', authorize('roles', 'edit'), validateBody(roleSchema.partial()), async (req, res) => {
  const before = await Role.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId }).lean();
  if (!before) throw ApiError.notFound('Role');
  if (before.key === 'super_admin') throw ApiError.forbidden('The Super Admin role cannot be modified');
  const { key: _ignored, ...patch } = req.body;
  const role = await Role.findByIdAndUpdate(req.params.id, { $set: patch }, { returnDocument: 'after', runValidators: true });
  // Permission changes take effect immediately for every user in the role.
  const users = await User.find({ role: role!._id }).distinct('_id');
  await Promise.all(users.map((u) => invalidate(`auth:user:${u}`)));
  await audit(req, { module: 'roles', action: 'update', entityId: role!._id, summary: `Updated role ${role!.name}`, before, after: role });
  ok(res, role);
});

router.delete('/:id', authorize('roles', 'delete'), async (req, res) => {
  const role = await Role.findOne({ _id: req.params.id, restaurant: req.auth!.restaurantId });
  if (!role) throw ApiError.notFound('Role');
  if (role.isSystem) throw ApiError.badRequest('System roles cannot be deleted');
  if (await User.exists({ role: role._id })) throw ApiError.conflict('Reassign users before deleting this role');
  await role.deleteOne();
  await audit(req, { module: 'roles', action: 'delete', entityId: role._id, summary: `Deleted role ${role.name}`, before: role });
  ok(res, { id: role._id });
});

export default router;
