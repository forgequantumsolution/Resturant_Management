import type { NextFunction, Request, Response } from 'express';
import { z, type ZodType } from 'zod';
import { Types } from 'mongoose';

/** Validates and replaces req.body with the parsed (coerced, stripped) value. */
export const validateBody = (schema: ZodType) => (req: Request, _res: Response, next: NextFunction) => {
  req.body = schema.parse(req.body ?? {});
  next();
};

export const objectId = () => z.string().refine((v) => Types.ObjectId.isValid(v), 'Invalid id');
export const money = () => z.coerce.number().min(0).max(1e9);
export const qty = () => z.coerce.number().positive().max(1e7);

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
