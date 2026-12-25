import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { StoreClock } from '../../stores/store-clock';
import {
  WECHAT_SUBSCRIBE_RETRY_BATCH_SIZE,
  getWechatSubscribeMaxAttempts,
  getWechatSubscribeRetryIntervalMs,
} from './wechat-subscribe.config';
import { WechatSubscribeService } from './wechat-subscribe.service';

@Injectable()
export class WechatSubscribeRetryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WechatSubscribeRetryService.name);
  private timer: NodeJS.Timeout | null = null;
  private scanning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly wechatSubscribeService: WechatSubscribeService,
    private readonly clock: StoreClock = new StoreClock(),
  ) {}

  onModuleInit(): void {
    const intervalMs = getWechatSubscribeRetryIntervalMs();
    if (intervalMs === null) {
      return;
    }
    void this.sweep();
    this.timer = setInterval(() => {
      void this.sweep();
    }, intervalMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async sweep(now: Date = this.clock.now()): Promise<string[]> {
    if (this.scanning) {
      return [];
    }
    this.scanning = true;
    try {
      return await this.retryDueMessages(now);
    } catch (error) {
      this.logger.error(
        '扫描失败订阅消息失败',
        error instanceof Error ? error.stack : String(error),
      );
      return [];
    } finally {
      this.scanning = false;
    }
  }

  async retryDueMessages(now: Date = this.clock.now()): Promise<string[]> {
    const maxAttempts = getWechatSubscribeMaxAttempts();
    const dueMessages = await this.prisma.wechatSubscribeMessage.findMany({
      where: {
        status: 'FAILED',
        attempts: { lt: maxAttempts },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }],
      take: WECHAT_SUBSCRIBE_RETRY_BATCH_SIZE,
      select: { id: true },
    });

    const sentIds: string[] = [];
    for (const { id } of dueMessages) {
      try {
        const retried = await this.wechatSubscribeService.retryFailedMessage(id, now);
        if (retried?.status === 'SENT') {
          sentIds.push(id);
        }
      } catch (error) {
        this.logger.warn(
          `订阅消息 ${id} 重试失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return sentIds;
  }
}
