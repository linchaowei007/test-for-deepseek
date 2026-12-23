import { RedisService } from '../redis/redis.service';

export interface AdminLoginRateLimiterOptions {
  maxFailures: number;
  windowMs: number;
  lockoutMs: number;
}

const DEFAULT_OPTIONS: AdminLoginRateLimiterOptions = {
  maxFailures: 5,
  windowMs: 15 * 60 * 1000,
  lockoutMs: 15 * 60 * 1000,
};

const LIMITER_PREFIX = 'supermarket:ratelimit:admin-login';

// 失败次数按首次失败开始计时；达到阈值后写入锁定键并清空失败计数。
const RECORD_FAILURE_SCRIPT = `
local retry = redis.call('PTTL', KEYS[2])
if retry and retry > 0 then
  return retry
end
local failures = redis.call('INCR', KEYS[1])
if failures == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
if failures >= tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
  redis.call('DEL', KEYS[1])
  return tonumber(ARGV[3])
end
return 0
`;

export class AdminLoginRateLimiter {
  private readonly options: AdminLoginRateLimiterOptions;

  constructor(
    private readonly redis: RedisService,
    options: Partial<AdminLoginRateLimiterOptions> = {},
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  private failuresKey(key: string): string {
    return `${LIMITER_PREFIX}:${key}:failures`;
  }

  private lockKey(key: string): string {
    return `${LIMITER_PREFIX}:${key}:lock`;
  }

  async getRetryAfterMs(key: string): Promise<number | null> {
    const ttl = await this.redis.client.pttl(this.lockKey(key));
    return ttl > 0 ? ttl : null;
  }

  async recordFailure(key: string): Promise<void> {
    await this.redis.client.eval(
      RECORD_FAILURE_SCRIPT,
      2,
      this.failuresKey(key),
      this.lockKey(key),
      this.options.windowMs,
      this.options.maxFailures,
      this.options.lockoutMs,
    );
  }

  async reset(key: string): Promise<void> {
    await this.redis.client.del(this.failuresKey(key), this.lockKey(key));
  }
}
