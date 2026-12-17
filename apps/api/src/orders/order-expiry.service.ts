import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OrderStatus as PrismaOrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  ORDER_EXPIRY_BATCH_SIZE,
  ORDER_EXPIRY_POLL_INTERVAL_MS,
} from './order-expiry.config';
import { OrdersService } from './orders.service';

@Injectable()
export class OrderExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderExpiryService.name);
  private timer: NodeJS.Timeout | null = null;
  private scanning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
  ) {}

  onModuleInit(): void {
    void this.sweep();
    this.timer = setInterval(() => {
      void this.sweep();
    }, ORDER_EXPIRY_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async sweep(now: Date = new Date()): Promise<string[]> {
    if (this.scanning) {
      return [];
    }
    this.scanning = true;
    try {
      return await this.expireDueOrders(now);
    } catch (error) {
      this.logger.error(
        '扫描超时未支付订单失败',
        error instanceof Error ? error.stack : String(error),
      );
      return [];
    } finally {
      this.scanning = false;
    }
  }

  async expireDueOrders(now: Date = new Date()): Promise<string[]> {
    const dueOrders = await this.prisma.order.findMany({
      where: {
        status: PrismaOrderStatus.PENDING_PAYMENT,
        payExpireAt: { lte: now },
        deletedAt: null,
      },
      orderBy: { payExpireAt: 'asc' },
      take: ORDER_EXPIRY_BATCH_SIZE,
      select: { id: true },
    });

    const expiredIds: string[] = [];
    for (const { id } of dueOrders) {
      try {
        const cancelled = await this.ordersService.expireOrder(id, now);
        if (cancelled) {
          expiredIds.push(id);
        }
      } catch (error) {
        this.logger.warn(
          `订单 ${id} 超时取消失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return expiredIds;
  }
}
