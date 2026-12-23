import { afterAll, describe, expect, it, vi } from 'vitest';
import { RedisService } from './redis.service';
import { CacheService } from './cache.service';
import { RateLimitService } from './rate-limit.service';

const redisA = new RedisService();
const redisB = new RedisService();
const cacheA = new CacheService(redisA);
const cacheB = new CacheService(redisB);
const rateLimit = new RateLimitService(redisA);
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

afterAll(async () => {
  await redisA.onModuleDestroy();
  await redisB.onModuleDestroy();
});

describe('CacheService (Redis)', () => {
  it('serves cached values across instances and reloads after invalidation', async () => {
    const namespace = `test-cache-${runId}`;
    const loader = vi.fn(async () => ({ version: loader.mock.calls.length }));

    await expect(cacheA.getOrSet(namespace, 'item', 30, loader)).resolves.toEqual({ version: 1 });
    await expect(cacheA.getOrSet(namespace, 'item', 30, loader)).resolves.toEqual({ version: 1 });
    await expect(cacheB.getOrSet(namespace, 'item', 30, loader)).resolves.toEqual({ version: 1 });
    expect(loader).toHaveBeenCalledTimes(1);

    await cacheB.invalidate(namespace);
    await expect(cacheA.getOrSet(namespace, 'item', 30, loader)).resolves.toEqual({ version: 2 });
    expect(loader).toHaveBeenCalledTimes(2);
  });
});

describe('RateLimitService (Redis)', () => {
  it('enforces a window, reports retry-after and allows again after expiry', async () => {
    const key = `test-limit-${runId}-window`;
    const windows = [{ name: 'minute', limit: 2, windowMs: 200 }];

    await expect(rateLimit.consume(key, windows)).resolves.toMatchObject({
      allowed: true,
      exceededWindow: null,
    });
    await expect(rateLimit.consume(key, windows)).resolves.toMatchObject({ allowed: true });

    const denied = await rateLimit.consume(key, windows);
    expect(denied).toMatchObject({ allowed: false, exceededWindow: 'minute' });
    expect(denied.retryAfterMs).toBeGreaterThan(0);
    expect(denied.retryAfterMs).toBeLessThanOrEqual(200);

    await sleep(260);
    await expect(rateLimit.consume(key, windows)).resolves.toMatchObject({ allowed: true });
  });

  it('releases reserved quota when a downstream step fails', async () => {
    const key = `test-limit-${runId}-release`;
    const windows = [{ name: 'minute', limit: 1, windowMs: 1000 }];

    await expect(rateLimit.consume(key, windows)).resolves.toMatchObject({ allowed: true });
    await expect(rateLimit.consume(key, windows)).resolves.toMatchObject({ allowed: false });

    await rateLimit.release(key, windows);
    await expect(rateLimit.consume(key, windows)).resolves.toMatchObject({ allowed: true });
  });

  it('checks all windows before incrementing any counter', async () => {
    const key = `test-limit-${runId}-multi`;
    const windows = [
      { name: 'minute', limit: 5, windowMs: 1000 },
      { name: 'day', limit: 2, windowMs: 1000 },
    ];

    await rateLimit.consume(key, windows);
    await rateLimit.consume(key, windows);
    await expect(rateLimit.consume(key, windows)).resolves.toMatchObject({
      allowed: false,
      exceededWindow: 'day',
    });
    await expect(
      redisA.client.get(`supermarket:ratelimit:${key}:minute`),
    ).resolves.toBe('2');
  });
});
