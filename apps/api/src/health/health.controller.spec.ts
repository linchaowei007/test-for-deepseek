import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { RedisService } from '../redis/redis.service';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('reports ok when Redis responds to ping', async () => {
    const ping = vi.fn().mockResolvedValue('PONG');
    const controller = new HealthController({ ping } as unknown as RedisService);

    await expect(controller.check()).resolves.toEqual({ status: 'ok', redis: 'ok' });
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it('returns 503 when Redis is unavailable', async () => {
    const ping = vi.fn().mockRejectedValue(new Error('connection refused'));
    const controller = new HealthController({ ping } as unknown as RedisService);

    const error = await controller.check().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getStatus()).toBe(503);
    expect((error as ServiceUnavailableException).message).toBe('Redis 不可用');
  });

  it('returns 503 when Redis responds unexpectedly', async () => {
    const ping = vi.fn().mockResolvedValue('OK');
    const controller = new HealthController({ ping } as unknown as RedisService);

    const error = await controller.check().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getStatus()).toBe(503);
  });
});
