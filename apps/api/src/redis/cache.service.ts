import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from './redis.service';

export const CACHE_NAMESPACES = {
  stores: 'stores',
  catalog: 'catalog',
} as const;

export const STOREFRONT_CACHE_TTL_SECONDS = 60;

const CACHE_PREFIX = 'supermarket:cache';

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);

  constructor(private readonly redis: RedisService) {}

  private versionKey(namespace: string): string {
    return `${CACHE_PREFIX}:version:${namespace}`;
  }

  private entryKey(namespace: string, version: string, key: string): string {
    return `${CACHE_PREFIX}:${namespace}:v${version}:${key}`;
  }

  async getOrSet<T>(
    namespace: string,
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    let cacheKey: string | null = null;
    try {
      const version = (await this.redis.get(this.versionKey(namespace))) ?? '0';
      cacheKey = this.entryKey(namespace, version, key);
      const cached = await this.redis.get(cacheKey);
      if (cached !== null) {
        try {
          return JSON.parse(cached) as T;
        } catch {
          this.logger.warn(`缓存内容无法解析，回源加载: ${cacheKey}`);
        }
      }
    } catch (error) {
      this.logger.warn(
        `读取缓存失败，回源加载: ${error instanceof Error ? error.message : String(error)}`,
      );
      return loader();
    }

    const value = await loader();
    if (cacheKey) {
      try {
        await this.redis.set(cacheKey, JSON.stringify(value), ttlSeconds);
      } catch (error) {
        this.logger.warn(
          `写入缓存失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return value;
  }

  async invalidate(namespace: string): Promise<void> {
    try {
      await this.redis.incr(this.versionKey(namespace));
    } catch (error) {
      this.logger.warn(
        `缓存版本失效失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
