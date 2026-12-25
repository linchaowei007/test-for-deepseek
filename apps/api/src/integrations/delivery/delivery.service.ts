import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';

export interface CreateDeliveryOrderInput {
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

function formatUtcStamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join('');
}

@Injectable()
export class DeliveryService {
  isMockEnabled(): boolean {
    return process.env.DELIVERY_MOCK === 'true';
  }

  async createDeliveryOrder(input: CreateDeliveryOrderInput): Promise<CreateDeliveryOrderResult> {
    if (!this.isMockEnabled()) {
      throw new AppError(ErrorCode.DELIVERY_FAILED, '同城配送服务未配置', 501);
    }

    const now = new Date();
    const courier = MOCK_COURIERS[hashOrderNo(input.orderNo) % MOCK_COURIERS.length]!;
    return {
      provider: 'DELIVERY_MOCK',
      providerOrderId: `mock-delivery-${input.orderNo}`,
      waybillNo: `MOCK${formatUtcStamp(now)}${randomBytes(3).toString('hex').toUpperCase()}`,
      courierName: courier.name,
      courierPhone: courier.phone,
      requestedAt: now,
    };
  }
}
