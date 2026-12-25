import { describe, expect, it, vi } from 'vitest';
import { StoreClock } from '../stores/store-clock';
import {
  MOCK_IDEMPOTENCY_MAX_ENTRIES,
  MOCK_IDEMPOTENCY_TTL_MS,
  MockIdempotencyCache,
} from './mock-idempotency-cache';

function createCache<T>(options?: { ttlMs?: number; maxEntries?: number }) {
  const clock = new StoreClock();
  const nowSpy = vi.spyOn(clock, 'now');
  let current = new Date('2026-12-25T00:00:00.000Z').getTime();
  nowSpy.mockImplementation(() => new Date(current));
  return {
    cache: new MockIdempotencyCache<T>(clock, options),
    advance(ms: number) {
      current += ms;
    },
  };
}

describe('MockIdempotencyCache', () => {
  it('uses a 24h TTL and 1000-entry limit by default', () => {
    expect(MOCK_IDEMPOTENCY_TTL_MS).toBe(24 * 60 * 60 * 1000);
    expect(MOCK_IDEMPOTENCY_MAX_ENTRIES).toBe(1000);
  });

  it('returns cached values until the TTL expires', () => {
    const { cache, advance } = createCache<string>({ ttlMs: 1000 });
    cache.set('key', 'value');
    expect(cache.get('key')).toBe('value');

    advance(999);
    expect(cache.get('key')).toBe('value');

    advance(1);
    expect(cache.get('key')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('evicts the oldest entry when exceeding maxEntries', () => {
    const { cache } = createCache<number>({ maxEntries: 2 });
    cache.set('first', 1);
    cache.set('second', 2);
    expect(cache.size).toBe(2);

    cache.set('third', 3);
    expect(cache.size).toBe(2);
    expect(cache.get('first')).toBeUndefined();
    expect(cache.get('second')).toBe(2);
    expect(cache.get('third')).toBe(3);
  });

  it('prunes expired entries before enforcing the size limit', () => {
    const { cache, advance } = createCache<number>({ ttlMs: 100, maxEntries: 2 });
    cache.set('first', 1);
    advance(100);
    cache.set('second', 2);
    cache.set('third', 3);

    expect(cache.size).toBe(2);
    expect(cache.get('first')).toBeUndefined();
    expect(cache.get('second')).toBe(2);
    expect(cache.get('third')).toBe(3);
  });

  it('refreshes value and expiry when the same key is set again', () => {
    const { cache, advance } = createCache<string>({ ttlMs: 100 });
    cache.set('key', 'old');
    advance(60);
    cache.set('key', 'new');
    advance(60);
    expect(cache.get('key')).toBe('new');
  });
});
