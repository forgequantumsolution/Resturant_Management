import type { Request } from 'express';
import type { QueryFilter, Model } from 'mongoose';
export type { QueryFilter };

export interface ListParams {
  page: number;
  limit: number;
  skip: number;
  sort: Record<string, 1 | -1>;
  search?: string;
  from?: Date;
  to?: Date;
}

export function parseList(req: Request, defaultSort = '-createdAt'): ListParams {
  const q = req.query as Record<string, string | undefined>;
  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 20));
  const sortStr = q.sort || defaultSort;
  const sort: Record<string, 1 | -1> = {};
  for (const part of sortStr.split(',')) {
    if (!part) continue;
    const desc = part.startsWith('-');
    sort[desc ? part.slice(1) : part] = desc ? -1 : 1;
  }
  const { from, to } = dateRange(q);
  return { page, limit, skip: (page - 1) * limit, sort, search: q.search?.trim() || undefined, from, to };
}

/** Resolves preset (`today`, `yesterday`, `week`, `month`, `year`) or explicit from/to into a date range. */
export function dateRange(q: Record<string, string | undefined>): { from?: Date; to?: Date } {
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  switch (q.range) {
    case 'today': return { from: startOfDay(now), to: endOfDay(now) };
    case 'yesterday': { const y = new Date(now); y.setDate(y.getDate() - 1); return { from: startOfDay(y), to: endOfDay(y) }; }
    case 'week': { const s = startOfDay(now); s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); return { from: s, to: endOfDay(now) }; }
    case 'month': return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: endOfDay(now) };
    case 'year': return { from: new Date(now.getFullYear(), 0, 1), to: endOfDay(now) };
  }
  return {
    from: q.from ? startOfDay(localDate(q.from)) : undefined,
    to: q.to ? endOfDay(localDate(q.to)) : undefined,
  };
}

/** `YYYY-MM-DD` is parsed as a local date (JS would otherwise treat it as UTC midnight). */
const localDate = (v: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v);

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function searchFilter(search: string | undefined, fields: string[]): QueryFilter<unknown> {
  if (!search || !fields.length) return {};
  const rx = new RegExp(escapeRegex(search), 'i');
  return { $or: fields.map((f) => ({ [f]: rx })) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function paginate(
  model: Model<any>,
  filter: Record<string, unknown>,
  p: ListParams,
  opts: { populate?: string | string[] | Record<string, unknown>[]; select?: string } = {},
) {
  const query = model.find(filter).sort(p.sort).skip(p.skip).limit(p.limit).lean();
  if (opts.populate) query.populate(opts.populate as never);
  if (opts.select) query.select(opts.select);
  const [items, total] = await Promise.all([query, model.countDocuments(filter)]);
  return { items, meta: { page: p.page, limit: p.limit, total, pages: Math.ceil(total / p.limit) } };
}
