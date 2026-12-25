import Redis from 'ioredis';
import { env } from './env';
import { logger } from './logger';

let client: Redis | null = null;

export function getRedis(): Redis | null {
  if (!env.REDIS_URL || env.NODE_ENV === 'test') return null;
  if (!client) {
    client = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: false });
    client.on('error', (e) => logger.warn({ err: e.message }, 'Redis error (cache disabled until reconnect)'));
  }
  return client;
}

/** Read-through cache. Degrades gracefully to a direct call when Redis is unavailable. */
export async function cached<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
  const r = getRedis();
  if (r && r.status === 'ready') {
    const hit = await r.get(key).catch(() => null);
    if (hit) return JSON.parse(hit) as T;
    const value = await loader();
    await r.set(key, JSON.stringify(value), 'EX', ttlSeconds).catch(() => undefined);
    return value;
  }
  return loader();
}

export async function invalidate(pattern: string) {
  const r = getRedis();
  if (!r || r.status !== 'ready') return;
  const keys = await r.keys(pattern).catch(() => [] as string[]);
  if (keys.length) await r.del(...keys).catch(() => undefined);
}
