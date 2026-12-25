import type { Request } from 'express';
import type { ClientSession } from 'mongoose';
import { ActivityLog } from './activityLog.model';
import { logger } from '../../config/logger';

interface AuditInput {
  module: string;
  action: string;
  entityId?: unknown;
  summary?: string;
  before?: unknown;
  after?: unknown;
}

const strip = (v: unknown) => {
  if (!v || typeof v !== 'object') return v;
  const o = JSON.parse(JSON.stringify(v));
  delete o.passwordHash; delete o.__v;
  return o;
};

/** Writes an audit trail entry (business rule 10). Inside a transaction it commits with the change. */
export async function audit(req: Request, input: AuditInput, session?: ClientSession) {
  try {
    await ActivityLog.create(
      [{
        restaurant: req.auth?.restaurantId,
        branch: req.branchId,
        user: req.auth?.userId,
        userName: req.auth?.name,
        module: input.module,
        action: input.action,
        entityId: input.entityId ? String(input.entityId) : undefined,
        summary: input.summary,
        before: strip(input.before),
        after: strip(input.after),
        ip: req.ip,
      }],
      { session },
    );
  } catch (err) {
    if (session) throw err;
    logger.warn({ err }, 'Failed to write audit log');
  }
}
