import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { env } from '../config/env';
import { cached } from '../config/redis';
import { ApiError } from './http';
import type { Action, Module } from './permissions';
import type { AuthContext } from './types';
import { User } from '../modules/auth/user.model';

interface AccessPayload { sub: string; sid?: string }

export function signAccessToken(userId: string, sessionId: string) {
  return jwt.sign({ sub: userId, sid: sessionId } satisfies AccessPayload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
  });
}

/** Builds the auth context for a user; cached briefly and invalidated on user/role change. */
export async function loadAuthContext(userId: string): Promise<AuthContext | null> {
  return cached(`auth:user:${userId}`, 60, async () => {
    const user = await User.findById(userId).populate('role').lean();
    if (!user || !user.isActive) return null;
    const role = user.role as unknown as { key: string; permissions: Record<string, string[]>; allBranches: boolean } | null;
    if (!role) return null;
    return {
      userId: String(user._id),
      name: user.name,
      email: user.email,
      roleKey: role.key,
      permissions: role.permissions as AuthContext['permissions'],
      restaurantId: String(user.restaurant),
      branchIds: (user.branches ?? []).map(String),
      allBranches: !!role.allBranches,
    };
  });
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  if (!token) throw ApiError.unauthorized();
  let payload: AccessPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessPayload;
  } catch {
    throw new ApiError(401, 'Session expired', 'TOKEN_EXPIRED');
  }
  const ctx = await loadAuthContext(payload.sub);
  if (!ctx) throw ApiError.unauthorized('Account disabled or not found');
  req.auth = { ...ctx, sessionId: payload.sid };

  // Branch scoping: the client sends the active branch; we verify the user may act on it.
  const branch = (req.headers['x-branch-id'] as string | undefined) || undefined;
  if (branch) {
    if (!Types.ObjectId.isValid(branch)) throw ApiError.badRequest('Invalid branch');
    if (!ctx.allBranches && !ctx.branchIds.includes(branch)) throw ApiError.forbidden('No access to this branch');
    req.branchId = branch;
  } else if (!ctx.allBranches && ctx.branchIds.length === 1) {
    req.branchId = ctx.branchIds[0];
  }
  next();
}

export function can(ctx: AuthContext | undefined, module: Module, action: Action) {
  if (!ctx) return false;
  if (ctx.roleKey === 'super_admin') return true;
  return !!ctx.permissions?.[module]?.includes(action);
}

export const authorize = (module: Module, action: Action) => (req: Request, _res: Response, next: NextFunction) => {
  if (!can(req.auth, module, action)) throw ApiError.forbidden(`Missing permission: ${module}.${action}`);
  next();
};

/** Ensures a branch is selected for branch-scoped resources (inventory, orders, ...). */
export function requireBranch(req: Request, _res: Response, next: NextFunction) {
  if (!req.branchId) throw ApiError.badRequest('Select a branch first (x-branch-id header)');
  next();
}
