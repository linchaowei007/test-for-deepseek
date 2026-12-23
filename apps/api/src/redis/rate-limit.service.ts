import { Injectable } from '@nestjs/common';
import { RedisService } from './redis.service';

export interface RateLimitWindow {
  name: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  exceededWindow: string | null;
  retryAfterMs: number;
}

const RATE_LIMIT_PREFIX = 'supermarket:ratelimit';

// 先检查全部窗口再统一自增，避免一个窗口超限时另一个窗口被误计数。
const CONSUME_SCRIPT = `
local count = #KEYS
for i = 1, count do
  local current = tonumber(redis.call('GET', KEYS[i]) or '0')
  local limit = tonumber(ARGV[i])
  if current >= limit then
    local ttl = redis.call('PTTL', KEYS[i])
    if ttl < 0 then
      ttl = tonumber(ARGV[count + i])
    end
    return {0, i, ttl}
  end
end
for i = 1, count do
  local nextValue = redis.call('INCR', KEYS[i])
  if nextValue == 1 then
    redis.call('PEXPIRE', KEYS[i], ARGV[count + i])
  end
end
return {1, 0, 0}
`;

const RELEASE_SCRIPT = `
for i = 1, #KEYS do
  local current = tonumber(redis.call('GET', KEYS[i]) or '0')
  if current > 0 then
    redis.call('DECR', KEYS[i])
  end
end
return 1
`;

@Injectable()
export class RateLimitService {
  constructor(private readonly redis: RedisService) {}

  private keyPrefix(scopedKey: string): string {
    return `${RATE_LIMIT_PREFIX}:${scopedKey}`;
  }

  async consume(scopedKey: string, windows: RateLimitWindow[]): Promise<RateLimitResult> {
    if (windows.length === 0) {
      return { allowed: true, exceededWindow: null, retryAfterMs: 0 };
    }
    const prefix = this.keyPrefix(scopedKey);
    const keys = windows.map((window) => `${prefix}:${window.name}`);
    const args = [...windows.map((window) => window.limit), ...windows.map((window) => window.windowMs)];
    const raw = (await this.redis.client.eval(
      CONSUME_SCRIPT,
      keys.length,
      ...keys,
      ...args,
    )) as [number | string, number | string, number | string];
    const allowed = Number(raw[0]) === 1;
    const exceededIndex = Number(raw[1]);
    return {
      allowed,
      exceededWindow: allowed ? null : (windows[exceededIndex - 1]?.name ?? null),
      retryAfterMs: allowed ? 0 : Math.max(0, Number(raw[2])),
    };
  }

  async release(scopedKey: string, windows: RateLimitWindow[]): Promise<void> {
    if (windows.length === 0) {
      return;
    }
    const prefix = this.keyPrefix(scopedKey);
    const keys = windows.map((window) => `${prefix}:${window.name}`);
    await this.redis.client.eval(RELEASE_SCRIPT, keys.length, ...keys);
  }
}
