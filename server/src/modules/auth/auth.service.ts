import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { env } from '../../config/env';
import { invalidate } from '../../config/redis';
import { logger } from '../../config/logger';
import { ApiError } from '../../core/http';
import { signAccessToken, loadAuthContext } from '../../core/auth';
import { sendEmail } from '../../core/mailer';
import { User } from './user.model';
import { LoginActivity, Session } from './session.model';
import { Branch, Restaurant } from '../org/org.model';

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(48).toString('base64url');
export const hashPassword = (p: string) => bcrypt.hash(p, 12);

interface ClientInfo { ip?: string; userAgent?: string }

async function issueSession(userId: string, client: ClientInfo) {
  const refreshToken = newToken();
  const session = await Session.create({
    user: userId,
    tokenHash: sha256(refreshToken),
    ip: client.ip,
    userAgent: client.userAgent,
    expiresAt: new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 86400_000),
    lastUsedAt: new Date(),
  });
  return { accessToken: signAccessToken(userId, String(session._id)), refreshToken, expiresAt: session.expiresAt };
}

export async function profile(userId: string) {
  const ctx = await loadAuthContext(userId);
  if (!ctx) throw ApiError.unauthorized();
  const [user, restaurant] = await Promise.all([
    User.findById(userId).populate('role', 'key name').populate('department', 'name').lean(),
    Restaurant.findById(ctx.restaurantId).lean(),
  ]);
  const branchFilter = ctx.allBranches ? { restaurant: ctx.restaurantId, isActive: true } : { _id: { $in: ctx.branchIds }, isActive: true };
  const branches = await Branch.find(branchFilter).select('name code city settings').sort('name').lean();
  return { user, restaurant, branches, permissions: ctx.permissions, roleKey: ctx.roleKey, allBranches: ctx.allBranches };
}

export async function login(email: string, password: string, client: ClientInfo) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  const valid = !!user && user.isActive && (await bcrypt.compare(password, user.passwordHash));
  await LoginActivity.create({ user: user?._id, email, success: valid, reason: valid ? undefined : 'Invalid credentials', ...client });
  if (!valid) throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  user.lastLoginAt = new Date();
  await user.save();
  const tokens = await issueSession(String(user._id), client);
  return { ...tokens, profile: await profile(String(user._id)) };
}

/** Rotates the refresh token: the presented token is invalidated and a new one issued. */
export async function refresh(refreshToken: string | undefined, client: ClientInfo) {
  if (!refreshToken) throw ApiError.unauthorized('No session');
  const session = await Session.findOne({ tokenHash: sha256(refreshToken) });
  if (!session || session.revokedAt || session.expiresAt < new Date()) throw ApiError.unauthorized('Session expired');
  const next = newToken();
  session.tokenHash = sha256(next);
  session.lastUsedAt = new Date();
  session.ip = client.ip;
  await session.save();
  return { accessToken: signAccessToken(String(session.user), String(session._id)), refreshToken: next, expiresAt: session.expiresAt };
}

export async function logout(refreshToken: string | undefined) {
  if (!refreshToken) return;
  await Session.updateOne({ tokenHash: sha256(refreshToken) }, { $set: { revokedAt: new Date() } });
}

export async function forgotPassword(email: string) {
  const user = await User.findOne({ email: email.toLowerCase(), isActive: true });
  if (!user) return; // Do not reveal whether the account exists.
  const token = newToken();
  await User.updateOne({ _id: user._id }, { $set: { resetTokenHash: sha256(token), resetTokenExpires: new Date(Date.now() + 30 * 60_000) } });
  const link = `${env.CLIENT_URL}/reset-password?token=${token}`;
  if (env.NODE_ENV !== 'production') logger.info({ link }, 'Password reset link (dev)');
  await sendEmail(user.email, 'Reset your password', `<p>Hi ${user.name},</p><p><a href="${link}">Reset your password</a>. The link expires in 30 minutes.</p>`);
}

export async function resetPassword(token: string, password: string) {
  const user = await User.findOne({ resetTokenHash: sha256(token), resetTokenExpires: { $gt: new Date() } });
  if (!user) throw ApiError.badRequest('Reset link is invalid or has expired');
  await User.updateOne(
    { _id: user._id },
    { $set: { passwordHash: await hashPassword(password), passwordChangedAt: new Date() }, $unset: { resetTokenHash: 1, resetTokenExpires: 1 } },
  );
  await Session.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await invalidate(`auth:user:${user._id}`);
}

export async function changePassword(userId: string, current: string, next: string, keepSessionId?: string) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user || !(await bcrypt.compare(current, user.passwordHash))) throw ApiError.badRequest('Current password is incorrect');
  user.passwordHash = await hashPassword(next);
  user.passwordChangedAt = new Date();
  await user.save();
  await Session.updateMany({ user: userId, _id: { $ne: keepSessionId }, revokedAt: null }, { $set: { revokedAt: new Date() } });
}
