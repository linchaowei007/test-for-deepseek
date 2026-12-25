import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { StoreClock } from '../../stores/store-clock';
import { MockIdempotencyCache } from '../mock-idempotency-cache';

export interface CreateDeliveryOrderInput {
  idempotencyKey: string;
  orderNo: string;
  store: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  };
  receiverName: string;
  receiverPhone: string;
  addressDetail: string;
  latitude: number;
  longitude: number;
  remark: string | null;
  items: Array<{
    productName: string;
    skuName: string;
    quantity: number;
  }>;
}

export interface CreateDeliveryOrderResult {
  provider: string;
  providerOrderId: string;
  waybillNo: string;
  courierName: string;
  courierPhone: string;
  requestedAt: Date;
}

const MOCK_COURIERS = [
  { name: 'Mock 骑手 01', phone: '13800000001' },
  { name: 'Mock 骑手 02', phone: '13800000002' },
  { name: 'Mock 骑手 03', phone: '13800000003' },
  { name: 'Mock 骑手 04', phone: '13800000004' },
  { name: 'Mock 骑手 05', phone: '13800000005' },
] as const;

function hashOrderNo(orderNo: string): number {
  let hash = 0;
  for (const char of orderNo) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return hash;
}

@Injectable()
export class DeliveryService {
  private readonly mockOrders: MockIdempotencyCache<CreateDeliveryOrderResult>;

  constructor(
    private readonly clock: StoreClock = new StoreClock(),
    @Optional() mockOrders?: MockIdempotencyCache<CreateDeliveryOrderResult>,
  ) {
    this.mockOrders = mockOrders ?? new MockIdempotencyCache<CreateDeliveryOrderResult>(clock);
  }

  isMockEnabled(): boolean {
    return process.env.DELIVERY_MOCK === 'true';
  }

  async createDeliveryOrder(input: CreateDeliveryOrderInput): Promise<CreateDeliveryOrderResult> {
    if (!this.isMockEnabled()) {
      throw new AppError(ErrorCode.DELIVERY_FAILED, '同城配送服务未配置', 501);
    }

    const existing = this.mockOrders.get(input.idempotencyKey);
    if (existing) {
      return existing;
    }
    const courier = MOCK_COURIERS[hashOrderNo(input.orderNo) % MOCK_COURIERS.length]!;
    const waybillSuffix = createHash('sha256')
      .update(input.idempotencyKey)
      .digest('hex')
      .slice(0, 16)
      .toUpperCase();
    const result: CreateDeliveryOrderResult = {
      provider: 'DELIVERY_MOCK',
      providerOrderId: `mock-delivery-${input.orderNo}`,
      waybillNo: `MOCK${waybillSuffix}`,
      courierName: courier.name,
      courierPhone: courier.phone,
      requestedAt: this.clock.now(),
    };
    this.mockOrders.set(input.idempotencyKey, result);
    return result;
  }
}
