import type { OrderStatus } from '@supermarket/shared';

export interface StoreInfo {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  deliveryRadiusKm: number;
  isOpen: boolean;
}

export interface StorefrontSku {
  id: string;
  name: string;
  priceCents: number;
  availableStock: number;
}

export interface StorefrontProduct {
  id: string;
  name: string;
  description: string | null;
  skus: StorefrontSku[];
}

export interface StorefrontResponse {
  store: StoreInfo;
  products: StorefrontProduct[];
}

export interface QuoteLine {
  skuId: string;
  productName: string;
  skuName: string;
  unitPriceCents: number;
  quantity: number;
  subtotalCents: number;
}

export interface QuoteResponse {
  storeId: string;
  lines: QuoteLine[];
  totalCents: number;
}

export interface OrderItem {
  id?: string;
  skuId?: string;
  productName: string;
  skuName: string;
  unitPriceCents: number;
  quantity: number;
  subtotalCents: number;
}

export interface OrderStatusLog {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  remark: string | null;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  transactionId: string;
  provider: string;
  amountCents: number;
  status: string;
  createdAt: string;
}

export interface OrderSummary {
  id: string;
  orderNo: string;
  status: OrderStatus;
  totalCents: number;
  createdAt: string;
  items: OrderItem[];
}

export interface OrderDetail extends OrderSummary {
  receiverName: string;
  receiverPhone: string;
  addressDetail: string;
  latitude: number;
  longitude: number;
  remark: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  statusLogs: OrderStatusLog[];
  payments: PaymentRecord[];
}

export interface CreateOrderPayload {
  storeId: string;
  items: Array<{ skuId: string; quantity: number }>;
  address: {
    receiverName: string;
    receiverPhone: string;
    detail: string;
    latitude: number;
    longitude: number;
  };
  remark?: string;
}

export interface PayResult {
  orderNo: string;
  status: OrderStatus;
  transactionId: string;
  idempotent: boolean;
}
