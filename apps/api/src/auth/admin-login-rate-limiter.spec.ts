import { describe, expect, it } from 'vitest';
import { AdminLoginRateLimiter } from './admin-login-rate-limiter';

describe('AdminLoginRateLimiter', () => {
  it('locks a key after reaching the failure limit and reports retry-after', () => {
    const limiter = new AdminLoginRateLimiter({
      maxFailures: 3,
      windowMs: 1000,
      lockoutMs: 5000,
    });

    expect(limiter.getRetryAfterMs('ip|admin', 0)).toBeNull();
    limiter.recordFailure('ip|admin', 0);
    limiter.recordFailure('ip|admin', 0);
    expect(limiter.getRetryAfterMs('ip|admin', 0)).toBeNull();
    limiter.recordFailure('ip|admin', 0);

    expect(limiter.getRetryAfterMs('ip|admin', 0)).toBe(5000);
    expect(limiter.getRetryAfterMs('ip|admin', 4000)).toBe(1000);
    expect(limiter.getRetryAfterMs('ip|admin', 5000)).toBeNull();
  });

  it('forgets failures older than the counting window', () => {
    const limiter = new AdminLoginRateLimiter({
      maxFailures: 2,
      windowMs: 1000,
      lockoutMs: 5000,
    });

    limiter.recordFailure('ip|admin', 0);
    limiter.recordFailure('ip|admin', 1500);
    expect(limiter.getRetryAfterMs('ip|admin', 1600)).toBeNull();
  });

  it('resets failures after a successful login', () => {
    const limiter = new AdminLoginRateLimiter({
      maxFailures: 2,
      windowMs: 1000,
      lockoutMs: 5000,
    });

    limiter.recordFailure('ip|admin', 0);
    limiter.recordFailure('ip|admin', 1);
    expect(limiter.getRetryAfterMs('ip|admin', 2)).toBe(4999);
    limiter.reset('ip|admin');
    expect(limiter.getRetryAfterMs('ip|admin', 2)).toBeNull();
    limiter.recordFailure('ip|admin', 2);
    expect(limiter.getRetryAfterMs('ip|admin', 2)).toBeNull();
  });

  it('keeps accounts and client addresses isolated', () => {
    const limiter = new AdminLoginRateLimiter({
      maxFailures: 1,
      windowMs: 1000,
      lockoutMs: 5000,
    });

    limiter.recordFailure('1.1.1.1|admin', 0);
    expect(limiter.getRetryAfterMs('1.1.1.1|admin', 0)).toBe(5000);
    expect(limiter.getRetryAfterMs('2.2.2.2|admin', 0)).toBeNull();
    expect(limiter.getRetryAfterMs('1.1.1.1|staff', 0)).toBeNull();
  });
});
