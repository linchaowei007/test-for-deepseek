import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../prisma/prisma.service';
import { StoreClock } from '../../stores/store-clock';
import { WechatSubscribeRetryService } from './wechat-subscribe-retry.service';
import { WechatSubscribeService } from './wechat-subscribe.service';

const originalMaxAttempts = process.env.WECHAT_SUBSCRIBE_MAX_ATTEMPTS;

beforeEach(() => {
  process.env.WECHAT_SUBSCRIBE_MAX_ATTEMPTS = '3';
});

afterEach(() => {
  vi.restoreAllMocks();
  if (originalMaxAttempts === undefined) {
    delete process.env.WECHAT_SUBSCRIBE_MAX_ATTEMPTS;
  } else {
    process.env.WECHAT_SUBSCRIBE_MAX_ATTEMPTS = originalMaxAttempts;
  }
});

function createService(options: {
  findMany?: ReturnType<typeof vi.fn>;
  retryFailedMessage?: ReturnType<typeof vi.fn>;
}) {
  const findMany = options.findMany ?? vi.fn().mockResolvedValue([]);
  const retryFailedMessage =
    options.retryFailedMessage ?? vi.fn().mockResolvedValue({ status: 'SENT' });
  const clock = new StoreClock();
  const service = new WechatSubscribeRetryService(
    { wechatSubscribeMessage: { findMany } } as unknown as PrismaService,
    { retryFailedMessage } as unknown as WechatSubscribeService,
    clock,
  );
  return { service, findMany, retryFailedMessage, clock };
}

describe('WechatSubscribeRetryService', () => {
  it('scans due FAILED messages below the attempt limit in batch order', async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: 'message-1' }]);
    const retryFailedMessage = vi.fn().mockResolvedValue({ status: 'SENT' });
    const { service } = createService({ findMany, retryFailedMessage });
    const now = new Date('2026-12-25T12:00:00.000Z');

    const ids = await service.retryDueMessages(now);

    expect(ids).toEqual(['message-1']);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        status: 'FAILED',
        attempts: { lt: 3 },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }],
      take: 50,
      select: { id: true },
    });
    expect(retryFailedMessage).toHaveBeenCalledWith('message-1', now);
  });

  it('returns only messages that became SENT and continues after individual failures', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const findMany = vi.fn().mockResolvedValue([
      { id: 'message-1' },
      { id: 'message-2' },
      { id: 'message-3' },
    ]);
    const retryFailedMessage = vi.fn(async (id: string) => {
      if (id === 'message-1') {
        return { status: 'SENT' };
      }
      if (id === 'message-2') {
        return { status: 'FAILED' };
      }
      throw new Error('driver unavailable');
    });
    const { service } = createService({ findMany, retryFailedMessage });

    expect(await service.retryDueMessages(new Date())).toEqual(['message-1']);
    expect(retryFailedMessage).toHaveBeenCalledTimes(3);
  });

  it('logs scan failures during sweep without throwing', async () => {
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const findMany = vi.fn().mockRejectedValue(new Error('database unavailable'));
    const { service } = createService({ findMany });

    expect(await service.sweep(new Date())).toEqual([]);
    expect(errorSpy).toHaveBeenCalled();
  });
});
