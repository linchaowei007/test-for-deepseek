import { Logger } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service';
import { OrderExpiryService } from './order-expiry.service';
import { OrdersService } from './orders.service';

const originalAutoCompleteHours = process.env.ORDER_AUTO_COMPLETE_HOURS;

function restoreEnv(): void {
  if (originalAutoCompleteHours === undefined) {
    delete process.env.ORDER_AUTO_COMPLETE_HOURS;
  } else {
    process.env.ORDER_AUTO_COMPLETE_HOURS = originalAutoCompleteHours;
  }
}

afterEach(() => {
  restoreEnv();
  vi.restoreAllMocks();
});

function createService(options: {
  findMany?: ReturnType<typeof vi.fn>;
  autoCompleteOrder?: ReturnType<typeof vi.fn>;
}) {
  const findMany = options.findMany ?? vi.fn().mockResolvedValue([]);
  const autoCompleteOrder = options.autoCompleteOrder ?? vi.fn().mockResolvedValue(null);
  const service = new OrderExpiryService(
    { order: { findMany } } as unknown as PrismaService,
    { autoCompleteOrder } as unknown as OrdersService,
  );
  return { service, findMany, autoCompleteOrder };
}

describe('OrderExpiryService auto-complete scan', () => {
  it('excludes pending-refund orders in the scan query and reuses the resolved timeout', async () => {
    process.env.ORDER_AUTO_COMPLETE_HOURS = '24';
    const findMany = vi.fn().mockResolvedValue([{ id: 'order-1' }]);
    const autoCompleteOrder = vi.fn().mockResolvedValue({ id: 'order-1' });
    const { service } = createService({ findMany, autoCompleteOrder });
    const now = new Date('2026-12-25T12:00:00.000Z');
    const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const ids = await service.autoCompleteDueOrders(now);

    expect(ids).toEqual(['order-1']);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: OrderStatus.DELIVERING,
          deletedAt: null,
          refundOrders: { none: { status: 'PENDING' } },
          OR: [
            { deliveryRequestedAt: { lte: cutoff } },
            { deliveryRequestedAt: null, updatedAt: { lte: cutoff } },
          ],
        },
      }),
    );
    expect(autoCompleteOrder).toHaveBeenCalledWith(
      'order-1',
      now,
      24 * 60 * 60 * 1000,
    );
  });

  it('skips the scan entirely when ORDER_AUTO_COMPLETE_HOURS is 0', async () => {
    process.env.ORDER_AUTO_COMPLETE_HOURS = '0';
    const { service, findMany, autoCompleteOrder } = createService({});

    expect(await service.autoCompleteDueOrders(new Date())).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
    expect(autoCompleteOrder).not.toHaveBeenCalled();
  });

  it('continues auto-complete when the payment-expiry scan fails during sweep', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service } = createService({});
    vi.spyOn(service, 'expireDueOrders').mockRejectedValue(new Error('query failed'));
    vi.spyOn(service, 'autoCompleteDueOrders').mockResolvedValue(['order-1']);

    expect(await service.sweep(new Date())).toEqual(['order-1']);
  });
});
