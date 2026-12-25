import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { logger } from '../config/logger';
import { isProd } from '../config/env';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = 'ERROR', public details?: unknown) {
    super(message);
  }
  static badRequest(msg: string, details?: unknown) { return new ApiError(400, msg, 'BAD_REQUEST', details); }
  static unauthorized(msg = 'Authentication required') { return new ApiError(401, msg, 'UNAUTHORIZED'); }
  static forbidden(msg = 'You do not have permission to perform this action') { return new ApiError(403, msg, 'FORBIDDEN'); }
  static notFound(what = 'Resource') { return new ApiError(404, `${what} not found`, 'NOT_FOUND'); }
  static conflict(msg: string, details?: unknown) { return new ApiError(409, msg, 'CONFLICT', details); }
}

/** Uniform success envelope: { success, data, meta? } */
export function ok(res: Response, data: unknown, meta?: Record<string, unknown>, status = 200) {
  return res.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
}
export const created = (res: Response, data: unknown) => ok(res, data, undefined, 201);

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(new ApiError(404, `Route ${req.method} ${req.originalUrl} not found`, 'NOT_FOUND'));
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  let e: ApiError;
  if (err instanceof ApiError) e = err;
  else if (err instanceof ZodError) {
    e = ApiError.badRequest('Validation failed', err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  } else if (err instanceof mongoose.Error.ValidationError) {
    e = ApiError.badRequest('Validation failed', Object.values(err.errors).map((x) => ({ path: x.path, message: x.message })));
  } else if (err instanceof mongoose.Error.CastError) {
    e = ApiError.badRequest(`Invalid value for ${err.path}`);
  } else if ((err as { code?: number })?.code === 11000) {
    const keys = Object.keys((err as { keyValue?: object }).keyValue ?? {});
    e = ApiError.conflict(`Duplicate value for ${keys.join(', ') || 'unique field'}`);
  } else {
    logger.error({ err, url: req.originalUrl }, 'Unhandled error');
    e = new ApiError(500, isProd ? 'Internal server error' : String((err as Error)?.message ?? err), 'INTERNAL');
  }
  res.status(e.status).json({ success: false, error: { code: e.code, message: e.message, details: e.details } });
}
