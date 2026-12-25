import { Router, type Request, type Response } from 'express';
import type { Model } from 'mongoose';
import type { ZodObject } from 'zod';
import { authorize } from './auth';
import { ApiError, created, ok } from './http';
import type { Module } from './permissions';
import { paginate, parseList, searchFilter } from './query';
import type { Filter } from './types';
import { validateBody } from './validate';
import { audit } from '../modules/audit/audit.service';

export interface CrudOptions {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: Model<any>;
  module: Module;
  name: string;
  schema: ZodObject;
  /** 'branch' = documents carry a `branch` field scoped to the active branch; 'restaurant' = shared across branches. */
  scope: 'branch' | 'restaurant';
  searchFields?: string[];
  populate?: string | string[];
  defaultSort?: string;
  /** Extra filters from query string, e.g. ?status=ACTIVE */
  filterKeys?: string[];
  softDelete?: boolean;
  beforeCreate?: (req: Request, data: Filter) => Promise<Filter> | Filter;
}

export function scopeFilter(req: Request, scope: 'branch' | 'restaurant'): Filter {
  const f: Filter = { restaurant: req.auth!.restaurantId };
  if (scope === 'branch') {
    if (!req.branchId) throw ApiError.badRequest('Select a branch first');
    f.branch = req.branchId;
  }
  return f;
}

/** Generates list/get/create/update/delete endpoints for simple master-data resources. */
export function crudRouter(o: CrudOptions, router = Router()) {
  const base = (req: Request) => scopeFilter(req, o.scope);

  router.get('/', authorize(o.module, 'view'), async (req: Request, res: Response) => {
    const p = parseList(req, o.defaultSort);
    const filter: Filter = { ...base(req), ...searchFilter(p.search, o.searchFields ?? ['name']) };
    for (const k of o.filterKeys ?? []) {
      const v = req.query[k];
      if (v !== undefined && v !== '') filter[k] = v === 'true' ? true : v === 'false' ? false : v;
    }
    if (o.softDelete) filter.isDeleted = { $ne: true };
    const { items, meta } = await paginate(o.model, filter, p, { populate: o.populate });
    ok(res, items, meta);
  });

  router.get('/:id', authorize(o.module, 'view'), async (req, res) => {
    const doc = await o.model.findOne({ _id: req.params.id, ...base(req) }).populate(o.populate ?? []).lean();
    if (!doc) throw ApiError.notFound(o.name);
    ok(res, doc);
  });

  router.post('/', authorize(o.module, 'create'), validateBody(o.schema), async (req, res) => {
    let data: Filter = { ...req.body, ...base(req), createdBy: req.auth!.userId };
    if (o.beforeCreate) data = await o.beforeCreate(req, data);
    const doc = await o.model.create(data);
    await audit(req, { module: o.module, action: 'create', entityId: doc._id, summary: `Created ${o.name}`, after: doc });
    created(res, doc);
  });

  router.patch('/:id', authorize(o.module, 'edit'), validateBody(o.schema.partial()), async (req, res) => {
    const before = await o.model.findOne({ _id: req.params.id, ...base(req) }).lean();
    if (!before) throw ApiError.notFound(o.name);
    const doc = await o.model.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after', runValidators: true });
    await audit(req, { module: o.module, action: 'update', entityId: doc!._id, summary: `Updated ${o.name}`, before, after: doc });
    ok(res, doc);
  });

  router.delete('/:id', authorize(o.module, 'delete'), async (req, res) => {
    const before = await o.model.findOne({ _id: req.params.id, ...base(req) }).lean();
    if (!before) throw ApiError.notFound(o.name);
    if (o.softDelete) await o.model.updateOne({ _id: req.params.id }, { $set: { isDeleted: true, isActive: false } });
    else await o.model.deleteOne({ _id: req.params.id });
    await audit(req, { module: o.module, action: 'delete', entityId: req.params.id, summary: `Deleted ${o.name}`, before });
    ok(res, { id: req.params.id });
  });

  return router;
}
