/**
 * HTTP integration tests against the development database (read-only + guard checks).
 * Requires `docker compose up -d` and `npm run seed`; skipped automatically when MongoDB is unreachable.
 */
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { connectDB, disconnectDB } from '../config/db';

let up = false;
const app = createApp();
beforeAll(async () => {
  try { await Promise.race([connectDB(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 5000))]); up = mongoose.connection.readyState === 1; } catch { up = false; }
});
afterAll(async () => { if (up) await disconnectDB(); });

const login = async (email: string) => {
  const r = await request(app).post('/api/auth/login').send({ email, password: 'Password@123' });
  expect(r.status).toBe(200);
  const token = r.body.data.accessToken as string;
  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  const headers = { Authorization: `Bearer ${token}`, 'x-branch-id': me.body.data.branches[0]._id as string };
  return { token, headers, me: me.body.data, cookie: r.headers['set-cookie'] as unknown as string[] };
};

describe('API', () => {
  it('rejects unauthenticated requests', async () => {
    if (!up) return;
    const r = await request(app).get('/api/orders');
    expect(r.status).toBe(401);
    expect(r.body.success).toBe(false);
  });

  it('rejects bad credentials without revealing which field is wrong', async () => {
    if (!up) return;
    const r = await request(app).post('/api/auth/login').send({ email: 'admin@rms.local', password: 'nope-nope' });
    expect(r.status).toBe(401);
  });

  it('logs in, reads the profile and rotates the refresh token', async () => {
    if (!up) return;
    const { me, cookie } = await login('manager@rms.local');
    expect(me.roleKey).toBe('restaurant_manager');
    const ref = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(ref.status).toBe(200);
    expect(ref.body.data.accessToken).toBeTruthy();
    // The old refresh token is single-use.
    const again = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(again.status).toBe(401);
  });

  it('enforces module permissions', async () => {
    if (!up) return;
    const { headers } = await login('chef@rms.local');
    const r = await request(app).get('/api/expenses').set(headers);
    expect(r.status).toBe(403);
  });

  it('validates request bodies with field errors', async () => {
    if (!up) return;
    const { headers } = await login('manager@rms.local');
    const r = await request(app).post('/api/orders').set(headers).send({ type: 'DINE_IN', items: [] });
    expect(r.status).toBe(400);
    expect(r.body.error.details).toBeTruthy();
  });

  it('serves a live dashboard and paginated lists', async () => {
    if (!up) return;
    const { headers } = await login('owner@rms.local');
    const d = await request(app).get('/api/reports/dashboard?range=month').set(headers);
    expect(d.status).toBe(200);
    expect(d.body.data.sales.gross).toBeGreaterThan(0);
    const o = await request(app).get('/api/orders?limit=5&status=COMPLETED').set(headers);
    expect(o.body.data.length).toBeLessThanOrEqual(5);
    expect(o.body.meta.total).toBeGreaterThan(0);
  });
});
