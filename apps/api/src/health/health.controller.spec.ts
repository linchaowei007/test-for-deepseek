import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';
import { HealthController } from './health.controller';

function createPrismaMock(queryRaw = vi.fn().mockResolvedValue([{ 1: 1 }])) {
  return { $queryRaw: queryRaw };
}

describe('HealthController', () => {
  it('reports ok when Redis responds to ping and MySQL answers SELECT 1', async () => {
    const ping = vi.fn().mockResolvedValue('PONG');
    const prisma = createPrismaMock();
    const controller = new HealthController(
      { ping } as unknown as RedisService,
      prisma as unknown as PrismaService,
    );

    await expect(controller.check()).resolves.toEqual({
      status: 'ok',
      redis: 'ok',
      database: 'ok',
    });
    expect(ping).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('returns 503 when Redis is unavailable', async () => {
    const ping = vi.fn().mockRejectedValue(new Error('connection refused'));
    const prisma = createPrismaMock();
    const controller = new HealthController(
      { ping } as unknown as RedisService,
      prisma as unknown as PrismaService,
    );

    const error = await controller.check().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getStatus()).toBe(503);
    expect((error as ServiceUnavailableException).message).toBe('Redis 不可用');
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('returns 503 when Redis responds unexpectedly', async () => {
    const ping = vi.fn().mockResolvedValue('OK');
    const controller = new HealthController(
      { ping } as unknown as RedisService,
      createPrismaMock() as unknown as PrismaService,
    );

    const error = await controller.check().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getStatus()).toBe(503);
  });

  it('returns 503 when MySQL is unavailable', async () => {
    const ping = vi.fn().mockResolvedValue('PONG');
    const queryRaw = vi.fn().mockRejectedValue(new Error('database unavailable'));
    const controller = new HealthController(
      { ping } as unknown as RedisService,
      createPrismaMock(queryRaw) as unknown as PrismaService,
    );

    const error = await controller.check().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getStatus()).toBe(503);
    expect((error as ServiceUnavailableException).message).toBe('数据库不可用');
  });
});
