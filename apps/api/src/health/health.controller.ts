import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export interface HealthView {
  status: 'ok';
  redis: 'ok';
  database: 'ok';
}

@Controller('health')
export class HealthController {
  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  async check(): Promise<HealthView> {
    try {
      const pong = await this.redis.ping(1500);
      if (pong !== 'PONG') {
        throw new Error(`Unexpected Redis ping response: ${pong}`);
      }
    } catch {
      throw new ServiceUnavailableException('Redis 不可用');
    }
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('数据库不可用');
    }
    return { status: 'ok', redis: 'ok', database: 'ok' };
  }
}
