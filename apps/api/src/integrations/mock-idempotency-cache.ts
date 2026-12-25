import { StoreClock } from '../stores/store-clock';

export const MOCK_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const MOCK_IDEMPOTENCY_MAX_ENTRIES = 1000;

interface MockIdempotencyEntry<T> {
  value: T;
  expiresAt: number;
}

export interface MockIdempotencyCacheOptions {
  ttlMs?: number;
  maxEntries?: number;
}

export class MockIdempotencyCache<T> {
  private readonly entries = new Map<string, MockIdempotencyEntry<T>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(
    private readonly clock: StoreClock,
    options: MockIdempotencyCacheOptions = {},
  ) {
    this.ttlMs = options.ttlMs ?? MOCK_IDEMPOTENCY_TTL_MS;
    this.maxEntries = options.maxEntries ?? MOCK_IDEMPOTENCY_MAX_ENTRIES;
  }

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAt <= this.clock.now().getTime()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    const now = this.clock.now().getTime();
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
    this.prune(now);
  }

  get size(): number {
    return this.entries.size;
  }

  private prune(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key);
      }
    }
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.entries.delete(oldestKey);
    }
  }
}
