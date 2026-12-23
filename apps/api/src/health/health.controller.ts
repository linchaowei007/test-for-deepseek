import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

export interface HealthView {
  status: 'ok';
  redis: 'ok';
}

@Controller('health')
export class HealthController {
  constructor(private readonly redis: RedisService) {}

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
    return { status: 'ok', redis: 'ok' };
  }
}
