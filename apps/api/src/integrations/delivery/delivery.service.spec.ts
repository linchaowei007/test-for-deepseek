import { afterEach, describe, expect, it } from 'vitest';
import { DeliveryService, type CreateDeliveryOrderInput } from './delivery.service';

const originalMockFlag = process.env.DELIVERY_MOCK;

const deliveryInput: CreateDeliveryOrderInput = {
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

  it('creates a mock delivery order with waybill and courier info', async () => {
    process.env.DELIVERY_MOCK = 'true';
    const service = new DeliveryService();

    expect(service.isMockEnabled()).toBe(true);
    const result = await service.createDeliveryOrder(deliveryInput);

    expect(result.provider).toBe('DELIVERY_MOCK');
    expect(result.providerOrderId).toBe('mock-delivery-202612250001');
    expect(result.waybillNo).toMatch(/^MOCK\d{14}[0-9A-F]{6}$/);
    expect(result.courierName).toMatch(/^Mock 骑手 \d{2}$/);
    expect(result.courierPhone).toMatch(/^1380000\d{4}$/);
    expect(result.requestedAt).toBeInstanceOf(Date);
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
