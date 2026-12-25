import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { isProd } from '../../config/env';
import { authenticate, authorize } from '../../core/auth';
import { ok } from '../../core/http';
import { paginate, parseList } from '../../core/query';
import { validateBody } from '../../core/validate';
import * as svc from './auth.service';
import { LoginActivity, Session } from './session.model';
import { User } from './user.model';

const COOKIE = 'rms_rt';
const setRefreshCookie = (res: Response, token: string, expires: Date) =>
  res.cookie(COOKIE, token, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/api/auth', expires });

const password = z.string().min(8, 'At least 8 characters').regex(/[A-Za-z]/, 'Must contain a letter').regex(/\d/, 'Must contain a number');

const router = Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

router.post('/login', loginLimiter, validateBody(z.object({ email: z.email(), password: z.string().min(1) })), async (req, res) => {
  const r = await svc.login(req.body.email, req.body.password, { ip: req.ip, userAgent: req.get('user-agent') });
  setRefreshCookie(res, r.refreshToken, r.expiresAt);
  ok(res, { accessToken: r.accessToken, ...r.profile });
});

router.post('/refresh', async (req, res) => {
  const r = await svc.refresh(req.cookies?.[COOKIE], { ip: req.ip, userAgent: req.get('user-agent') });
  setRefreshCookie(res, r.refreshToken, r.expiresAt);
  ok(res, { accessToken: r.accessToken });
});

router.post('/logout', async (req, res) => {
  await svc.logout(req.cookies?.[COOKIE]);
  res.clearCookie(COOKIE, { path: '/api/auth' });
  ok(res, { loggedOut: true });
});

router.post('/forgot-password', loginLimiter, validateBody(z.object({ email: z.email() })), async (req, res) => {
  await svc.forgotPassword(req.body.email);
  ok(res, { message: 'If the account exists, a reset link has been sent.' });
});

router.post('/reset-password', validateBody(z.object({ token: z.string().min(10), password })), async (req, res) => {
  await svc.resetPassword(req.body.token, req.body.password);
  ok(res, { message: 'Password updated. Please sign in.' });
});

router.get('/me', authenticate, async (req, res) => ok(res, await svc.profile(req.auth!.userId)));

router.patch('/me', authenticate, validateBody(z.object({ name: z.string().min(2), phone: z.string().optional() })), async (req, res) => {
  ok(res, await User.findByIdAndUpdate(req.auth!.userId, { $set: req.body }, { returnDocument: 'after' }));
});

router.post('/change-password', authenticate, validateBody(z.object({ currentPassword: z.string(), newPassword: password })), async (req, res) => {
  await svc.changePassword(req.auth!.userId, req.body.currentPassword, req.body.newPassword, req.auth!.sessionId);
  ok(res, { message: 'Password changed' });
});

router.get('/sessions', authenticate, async (req, res) => {
  const sessions = await Session.find({ user: req.auth!.userId, revokedAt: null, expiresAt: { $gt: new Date() } })
    .select('ip userAgent createdAt lastUsedAt').sort('-lastUsedAt').lean();
  ok(res, sessions.map((s) => ({ ...s, current: String(s._id) === req.auth!.sessionId })));
});

router.delete('/sessions/:id', authenticate, async (req, res) => {
  await Session.updateOne({ _id: req.params.id, user: req.auth!.userId }, { $set: { revokedAt: new Date() } });
  ok(res, { revoked: true });
});

router.get('/login-activity', authenticate, authorize('users', 'view'), async (req, res) => {
  const p = parseList(req);
  const users = await User.find({ restaurant: req.auth!.restaurantId }).distinct('_id');
  const { items, meta } = await paginate(LoginActivity, { user: { $in: users } }, p, { populate: { path: 'user', select: 'name email' } as never });
  ok(res, items, meta);
});

export default router;
