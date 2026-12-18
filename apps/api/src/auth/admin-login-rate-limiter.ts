export interface AdminLoginRateLimiterOptions {
  maxFailures: number;
  windowMs: number;
  lockoutMs: number;
}

interface AttemptState {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

const DEFAULT_OPTIONS: AdminLoginRateLimiterOptions = {
  maxFailures: 5,
  windowMs: 15 * 60 * 1000,
  lockoutMs: 15 * 60 * 1000,
};

export class AdminLoginRateLimiter {
  private readonly options: AdminLoginRateLimiterOptions;
  private readonly attempts = new Map<string, AttemptState>();

  constructor(options: Partial<AdminLoginRateLimiterOptions> = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  getRetryAfterMs(key: string, now: number = Date.now()): number | null {
    const state = this.attempts.get(key);
    if (!state) {
      return null;
    }
    if (state.lockedUntil > now) {
      return state.lockedUntil - now;
    }
    if (state.lockedUntil > 0 || now - state.firstFailureAt > this.options.windowMs) {
      this.attempts.delete(key);
    }
    return null;
  }

  recordFailure(key: string, now: number = Date.now()): void {
    const state = this.attempts.get(key);
    if (
      !state ||
      (state.lockedUntil > 0 && state.lockedUntil <= now) ||
      (state.lockedUntil === 0 && now - state.firstFailureAt > this.options.windowMs)
    ) {
      this.prune(now);
      this.attempts.set(key, { failures: 1, firstFailureAt: now, lockedUntil: 0 });
      this.maybeLock(key, now);
      return;
    }
    state.failures += 1;
    this.maybeLock(key, now);
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }

  private maybeLock(key: string, now: number): void {
    const state = this.attempts.get(key);
    if (state && state.failures >= this.options.maxFailures) {
      state.lockedUntil = now + this.options.lockoutMs;
    }
  }

  private prune(now: number): void {
    if (this.attempts.size < 1000) {
      return;
    }
    for (const [key, state] of this.attempts) {
      const expiredLock = state.lockedUntil > 0 && state.lockedUntil <= now;
      const expiredWindow =
        state.lockedUntil === 0 && now - state.firstFailureAt > this.options.windowMs;
      if (expiredLock || expiredWindow) {
        this.attempts.delete(key);
      }
    }
  }
}
