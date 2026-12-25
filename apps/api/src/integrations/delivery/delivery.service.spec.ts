import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreClock } from '../../stores/store-clock';
import { MockIdempotencyCache } from '../mock-idempotency-cache';
import { DeliveryService, type CreateDeliveryOrderInput } from './delivery.service';

const originalMockFlag = process.env.DELIVERY_MOCK;

const deliveryInput: CreateDeliveryOrderInput = {
  idempotencyKey: '202612250001',
  orderNo: '202612250001',
  store: {
    name: '本地超市演示店',
    address: '演示路 1 号',
    latitude: 39.9087,
    longitude: 116.3975,
  },
  receiverName: '张三',
  receiverPhone: '13800138000',
  addressDetail: '演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
  remark: null,
  items: [{ productName: '鲜牛奶', skuName: '500ml', quantity: 2 }],
};

describe('DeliveryService (mock)', () => {
  afterEach(() => {
    if (originalMockFlag === undefined) {
      delete process.env.DELIVERY_MOCK;
    } else {
      process.env.DELIVERY_MOCK = originalMockFlag;
    }
  });

  it('uses the injected clock and returns an idempotent mock delivery order', async () => {
    process.env.DELIVERY_MOCK = 'true';
    const fixedNow = new Date('2026-12-25T04:10:00.000Z');
    const later = new Date('2026-12-25T04:15:00.000Z');
    const clock = new StoreClock();
    const nowSpy = vi.spyOn(clock, 'now').mockReturnValue(fixedNow);
    const service = new DeliveryService(clock);

    expect(service.isMockEnabled()).toBe(true);
    const first = await service.createDeliveryOrder(deliveryInput);

    expect(first).toMatchObject({
      provider: 'DELIVERY_MOCK',
      providerOrderId: 'mock-delivery-202612250001',
      waybillNo: expect.stringMatching(/^MOCK[0-9A-F]{16}$/),
      courierName: expect.stringMatching(/^Mock 骑手 \d{2}$/),
      courierPhone: expect.stringMatching(/^1380000\d{4}$/),
      requestedAt: fixedNow,
    });

    nowSpy.mockReturnValue(later);
    const retried = await service.createDeliveryOrder(deliveryInput);
    expect(retried).toEqual(first);

    const otherOrder = await service.createDeliveryOrder({
      ...deliveryInput,
      idempotencyKey: '202612250002',
      orderNo: '202612250002',
    });
    expect(otherOrder.waybillNo).not.toBe(first.waybillNo);
    expect(otherOrder.requestedAt).toBe(later);
  });

  it('expires cached mock delivery orders after the idempotency TTL', async () => {
    process.env.DELIVERY_MOCK = 'true';
    const fixedNow = new Date('2026-12-25T04:10:00.000Z');
    const clock = new StoreClock();
    const nowSpy = vi.spyOn(clock, 'now').mockReturnValue(fixedNow);
    const service = new DeliveryService(
      clock,
      new MockIdempotencyCache(clock, { ttlMs: 1000 }),
    );

    const first = await service.createDeliveryOrder(deliveryInput);
    nowSpy.mockReturnValue(new Date(fixedNow.getTime() + 999));
    expect(await service.createDeliveryOrder(deliveryInput)).toEqual(first);

    nowSpy.mockReturnValue(new Date(fixedNow.getTime() + 1000));
    const regenerated = await service.createDeliveryOrder(deliveryInput);
    expect(regenerated.waybillNo).toBe(first.waybillNo);
    expect(regenerated.requestedAt).toEqual(new Date(fixedNow.getTime() + 1000));
  });

  it('assigns a stable mock courier for the same order', async () => {
    process.env.DELIVERY_MOCK = 'true';
    const service = new DeliveryService();

    const first = await service.createDeliveryOrder(deliveryInput);
    const second = await service.createDeliveryOrder(deliveryInput);

    expect(second.courierName).toBe(first.courierName);
    expect(second.courierPhone).toBe(first.courierPhone);
  });

  it('rejects dispatch with a 501 error when the mock switch is off', async () => {
    process.env.DELIVERY_MOCK = 'false';
    const service = new DeliveryService();

    expect(service.isMockEnabled()).toBe(false);
    await expect(service.createDeliveryOrder(deliveryInput)).rejects.toMatchObject({
      code: 'DELIVERY_FAILED',
      httpStatus: 501,
      message: '同城配送服务未配置',
    });
  });
});
