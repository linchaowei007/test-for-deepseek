import { afterAll, describe, expect, it } from 'vitest';
import { RedisService } from '../redis/redis.service';
import { AdminLoginRateLimiter } from './admin-login-rate-limiter';

const redisService = new RedisService();
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
let keySequence = 0;

function uniqueKey(label: string): string {
  keySequence += 1;
  return `${runId}|${label}|${keySequence}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

afterAll(async () => {
  await redisService.onModuleDestroy();
});

describe('AdminLoginRateLimiter (Redis)', () => {
  it('locks a key after reaching the failure limit and reports retry-after', async () => {
    const limiter = new AdminLoginRateLimiter(redisService, {
      maxFailures: 3,
      windowMs: 1000,
      lockoutMs: 300,
    });
    const key = uniqueKey('lock');

    await expect(limiter.getRetryAfterMs(key)).resolves.toBeNull();
    await limiter.recordFailure(key);
    await limiter.recordFailure(key);
    await expect(limiter.getRetryAfterMs(key)).resolves.toBeNull();
    await limiter.recordFailure(key);

    const retryAfter = await limiter.getRetryAfterMs(key);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(300);
    await sleep(350);
    await expect(limiter.getRetryAfterMs(key)).resolves.toBeNull();
  });

  it('forgets failures older than the counting window', async () => {
    const limiter = new AdminLoginRateLimiter(redisService, {
      maxFailures: 2,
      windowMs: 120,
      lockoutMs: 1000,
    });
    const key = uniqueKey('window');

    await limiter.recordFailure(key);
    await sleep(180);
    await limiter.recordFailure(key);
    await expect(limiter.getRetryAfterMs(key)).resolves.toBeNull();
    await limiter.recordFailure(key);
    await expect(limiter.getRetryAfterMs(key)).resolves.not.toBeNull();
  });

  it('resets failures after a successful login', async () => {
    const limiter = new AdminLoginRateLimiter(redisService, {
      maxFailures: 2,
      windowMs: 1000,
      lockoutMs: 1000,
    });
    const key = uniqueKey('reset');

    await limiter.recordFailure(key);
    await limiter.recordFailure(key);
    await expect(limiter.getRetryAfterMs(key)).resolves.not.toBeNull();
    await limiter.reset(key);
    await expect(limiter.getRetryAfterMs(key)).resolves.toBeNull();
    await limiter.recordFailure(key);
    await expect(limiter.getRetryAfterMs(key)).resolves.toBeNull();
  });

  it('keeps accounts and client addresses isolated', async () => {
    const limiter = new AdminLoginRateLimiter(redisService, {
      maxFailures: 1,
      windowMs: 1000,
      lockoutMs: 1000,
    });
    const keyA = uniqueKey('1.1.1.1|admin');
    const keyB = uniqueKey('2.2.2.2|admin');
    const keyC = uniqueKey('1.1.1.1|staff');

    await limiter.recordFailure(keyA);
    await expect(limiter.getRetryAfterMs(keyA)).resolves.not.toBeNull();
    await expect(limiter.getRetryAfterMs(keyB)).resolves.toBeNull();
    await expect(limiter.getRetryAfterMs(keyC)).resolves.toBeNull();
  });
});
