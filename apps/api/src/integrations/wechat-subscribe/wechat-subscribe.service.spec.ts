import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { StoreClock } from '../../stores/store-clock';
import { MockWechatSubscribeDriver } from './wechat-subscribe.driver';
import { WechatSubscribeService } from './wechat-subscribe.service';

const originalMockFlag = process.env.WECHAT_SUBSCRIBE_MOCK;

interface StoredMessage {
  id: string;
  orderId: string;
  customerId: string;
  template: string;
  templateId: string;
  title: string;
  content: string;
  page: string | null;
  data: unknown;
  status: string;
  provider: string;
  providerMessageId: string | null;
  openid: string | null;
  errorMessage: string | null;
  idempotencyKey: string;
  sentAt: Date | null;
  createdAt: Date;
}

function createFakePrisma(now: Date) {
  const messages: StoredMessage[] = [];
  const customerOpenid = new Map<string, string | null>([['customer-1', 'openid-1']]);
  let sequence = 0;
  return {
    messages,
    customer: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        customerOpenid.has(where.id)
          ? { id: where.id, openid: customerOpenid.get(where.id) ?? null }
          : null,
    },
    wechatSubscribeMessage: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) =>
        messages.find((message) => message.idempotencyKey === where.idempotencyKey) ?? null,
      create: async ({
        data,
      }: {
        data: Omit<StoredMessage, 'id' | 'createdAt' | 'providerMessageId' | 'errorMessage' | 'sentAt'> &
          Partial<Pick<StoredMessage, 'providerMessageId' | 'errorMessage' | 'sentAt'>>;
      }) => {
        if (messages.some((message) => message.idempotencyKey === data.idempotencyKey)) {
          const error = new Error('Unique constraint failed') as Error & { code: string };
          error.code = 'P2002';
          throw error;
        }
        sequence += 1;
        const created: StoredMessage = {
          providerMessageId: null,
          errorMessage: null,
          sentAt: null,
          ...data,
          id: `message-${sequence}`,
          createdAt: now,
        };
        messages.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredMessage>;
      }) => {
        const existing = messages.find((message) => message.id === where.id);
        if (!existing) {
          throw new Error('Message not found');
        }
        Object.assign(existing, data);
        return existing;
      },
    },
  };
}

describe('WechatSubscribeService (mock)', () => {
  beforeEach(() => {
    process.env.WECHAT_SUBSCRIBE_MOCK = 'true';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalMockFlag === undefined) {
      delete process.env.WECHAT_SUBSCRIBE_MOCK;
    } else {
      process.env.WECHAT_SUBSCRIBE_MOCK = originalMockFlag;
    }
  });

  it('persists a sent mock payment notification with template data', async () => {
    const paidAt = new Date('2026-12-25T03:01:00.000Z');
    const sentAt = new Date('2026-12-25T03:01:05.000Z');
    const clock = new StoreClock();
    vi.spyOn(clock, 'now').mockReturnValue(sentAt);
    const prisma = createFakePrisma(sentAt);
    const service = new WechatSubscribeService(
      prisma as never,
      clock,
      new MockWechatSubscribeDriver(clock),
    );

    const message = await service.notifyPaymentSuccess({
      orderId: 'order-1',
      orderNo: '202612250001',
      customerId: 'customer-1',
      amountCents: 1250,
      paidAt,
    });

    expect(message).toMatchObject({
      orderId: 'order-1',
      customerId: 'customer-1',
      template: 'PAYMENT_SUCCESS',
      templateId: 'MOCK_TPL_PAYMENT_SUCCESS',
      title: '支付成功通知',
      status: 'SENT',
      provider: 'WECHAT_SUBSCRIBE_MOCK',
      openid: 'openid-1',
      sentAt,
      idempotencyKey: 'PAYMENT_SUCCESS:order-1',
    });
    expect(message?.content).toContain('202612250001');
    expect(message?.content).toContain('¥12.50');
    expect(message?.data).toEqual({
      character_string1: { value: '202612250001' },
      amount2: { value: '¥12.50' },
      thing3: { value: '支付成功' },
      time4: { value: '2026-12-25 11:01' },
    });
    expect(message?.page).toBe('/pages/order-detail/index?id=order-1');
    expect(message?.providerMessageId).toMatch(/^mock-subscribe-[0-9a-f]{16}$/);
    expect(prisma.messages).toHaveLength(1);
  });

  it('deduplicates notifications by idempotency key', async () => {
    const clock = new StoreClock();
    const now = new Date('2026-12-25T03:01:05.000Z');
    vi.spyOn(clock, 'now').mockReturnValue(now);
    const prisma = createFakePrisma(now);
    const driver = new MockWechatSubscribeDriver(clock);
    const sendSpy = vi.spyOn(driver, 'send');
    const service = new WechatSubscribeService(prisma as never, clock, driver);
    const input = {
      orderId: 'order-1',
      orderNo: '202612250001',
      customerId: 'customer-1',
      amountCents: 1250,
      paidAt: new Date('2026-12-25T03:01:00.000Z'),
    };

    const first = await service.notifyPaymentSuccess(input);
    const second = await service.notifyPaymentSuccess(input);

    expect(second?.id).toBe(first?.id);
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(prisma.messages).toHaveLength(1);
  });

  it('includes waybill and courier details in delivery notifications', async () => {
    const clock = new StoreClock();
    const now = new Date('2026-12-25T04:00:05.000Z');
    vi.spyOn(clock, 'now').mockReturnValue(now);
    const prisma = createFakePrisma(now);
    const service = new WechatSubscribeService(
      prisma as never,
      clock,
      new MockWechatSubscribeDriver(clock),
    );

    const message = await service.notifyDeliveryShipped({
      orderId: 'order-1',
      orderNo: '202612250001',
      customerId: 'customer-1',
      waybillNo: 'MOCK1234567890ABCDEF',
      courierName: 'Mock 骑手 01',
      courierPhone: '13800000001',
      deliveryRequestedAt: new Date('2026-12-25T04:00:00.000Z'),
    });

    expect(message).toMatchObject({
      template: 'DELIVERY_SHIPPED',
      templateId: 'MOCK_TPL_DELIVERY_SHIPPED',
      title: '发货通知',
      status: 'SENT',
      idempotencyKey: 'DELIVERY_SHIPPED:order-1',
    });
    expect(message?.content).toContain('MOCK1234567890ABCDEF');
    expect(message?.content).toContain('Mock 骑手 01');
    expect(message?.content).toContain('13800000001');
    expect(message?.data).toEqual({
      character_string1: { value: '202612250001' },
      character_string2: { value: 'MOCK1234567890ABCDEF' },
      thing3: { value: 'Mock 骑手 01' },
      phone_number4: { value: '13800000001' },
      time5: { value: '2026-12-25 12:00' },
    });
  });

  it('records auto-complete and refund notifications with their own idempotency keys', async () => {
    const clock = new StoreClock();
    const now = new Date('2026-12-26T04:00:05.000Z');
    vi.spyOn(clock, 'now').mockReturnValue(now);
    const prisma = createFakePrisma(now);
    const service = new WechatSubscribeService(
      prisma as never,
      clock,
      new MockWechatSubscribeDriver(clock),
    );

    const completed = await service.notifyOrderAutoCompleted({
      orderId: 'order-1',
      orderNo: '202612250001',
      customerId: 'customer-1',
      completedAt: new Date('2026-12-26T04:00:00.000Z'),
    });
    const refunded = await service.notifyRefundCompleted({
      orderId: 'order-1',
      orderNo: '202612250001',
      customerId: 'customer-1',
      refundNo: 'RF20261225000001',
      amountCents: 500,
      refundedAt: new Date('2026-12-26T04:05:00.000Z'),
    });

    expect(completed).toMatchObject({
      template: 'ORDER_AUTO_COMPLETED',
      title: '自动确认收货通知',
      status: 'SENT',
      idempotencyKey: 'ORDER_AUTO_COMPLETED:order-1',
    });
    expect(completed?.content).toContain('自动确认收货');
    expect(refunded).toMatchObject({
      template: 'REFUND_COMPLETED',
      templateId: 'MOCK_TPL_REFUND_COMPLETED',
      title: '退款完成通知',
      status: 'SENT',
      idempotencyKey: 'REFUND_COMPLETED:RF20261225000001',
    });
    expect(refunded?.content).toContain('RF20261225000001');
    expect(refunded?.content).toContain('¥5.00');
    expect(prisma.messages).toHaveLength(2);
  });

  it('records a failed notification without throwing when the mock switch is off', async () => {
    process.env.WECHAT_SUBSCRIBE_MOCK = 'false';
    const clock = new StoreClock();
    const now = new Date('2026-12-25T03:01:05.000Z');
    vi.spyOn(clock, 'now').mockReturnValue(now);
    const prisma = createFakePrisma(now);
    const service = new WechatSubscribeService(
      prisma as never,
      clock,
      new MockWechatSubscribeDriver(clock),
    );

    const message = await service.notifyPaymentSuccess({
      orderId: 'order-1',
      orderNo: '202612250001',
      customerId: 'customer-1',
      amountCents: 1250,
      paidAt: new Date('2026-12-25T03:01:00.000Z'),
    });

    expect(message).toMatchObject({
      template: 'PAYMENT_SUCCESS',
      status: 'FAILED',
      providerMessageId: null,
      sentAt: null,
    });
    expect(message?.errorMessage).toContain('微信订阅消息服务未配置');
  });

  it('returns null without throwing when notification storage cannot be read', async () => {
    const clock = new StoreClock();
    const now = new Date('2026-12-25T03:01:05.000Z');
    vi.spyOn(clock, 'now').mockReturnValue(now);
    const prisma = createFakePrisma(now);
    prisma.wechatSubscribeMessage.findUnique = vi
      .fn()
      .mockRejectedValue(new Error('database unavailable')) as never;
    const service = new WechatSubscribeService(
      prisma as never,
      clock,
      new MockWechatSubscribeDriver(clock),
    );

    await expect(
      service.notifyPaymentSuccess({
        orderId: 'order-1',
        orderNo: '202612250001',
        customerId: 'customer-1',
        amountCents: 1250,
        paidAt: new Date('2026-12-25T03:01:00.000Z'),
      }),
    ).resolves.toBeNull();
  });

  it('records driver failures without throwing', async () => {
    const clock = new StoreClock();
    const now = new Date('2026-12-25T03:01:05.000Z');
    vi.spyOn(clock, 'now').mockReturnValue(now);
    const prisma = createFakePrisma(now);
    const failingDriver = {
      provider: 'FAILING_DRIVER',
      send: vi.fn().mockRejectedValue(new Error('upstream unavailable')),
    };
    const service = new WechatSubscribeService(prisma as never, clock, failingDriver);

    const message = await service.notifyPaymentSuccess({
      orderId: 'order-1',
      orderNo: '202612250001',
      customerId: 'customer-1',
      amountCents: 1250,
      paidAt: new Date('2026-12-25T03:01:00.000Z'),
    });

    expect(message).toMatchObject({
      status: 'FAILED',
      provider: 'FAILING_DRIVER',
      errorMessage: 'upstream unavailable',
    });
    expect(prisma.messages[0]?.status).toBe('FAILED');
  });
});
