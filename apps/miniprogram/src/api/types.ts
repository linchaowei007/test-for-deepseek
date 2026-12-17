import type { CustomerCouponStatus, OrderStatus } from '@supermarket/shared';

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

export interface QuoteCoupon {
  customerCouponId: string;
  couponId: string;
  title: string;
  thresholdCents: number;
  couponDiscountCents: number;
  discountCents: number;
}

export interface QuoteResponse {
  storeId: string;
  lines: QuoteLine[];
  totalCents: number;
  discountCents: number;
  payableCents: number;
  coupon: QuoteCoupon | null;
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
  discountCents: number;
  customerCouponId?: string | null;
  couponTitle?: string | null;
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
  customerCouponId: string | null;
  couponTitle: string | null;
  couponThresholdCents: number | null;
  couponDiscountCents: number | null;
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
  customerCouponId?: string;
}

export interface AvailableCoupon {
  id: string;
  title: string;
  thresholdCents: number;
  discountCents: number;
  totalQuantity: number;
  claimedCount: number;
  remainingQuantity: number;
  validFrom: string;
  validUntil: string;
  status: 'ACTIVE' | 'INACTIVE';
  claimedByMe: boolean;
}

export interface MyCoupon {
  id: string;
  couponId: string;
  title: string;
  thresholdCents: number;
  discountCents: number;
  validFrom: string;
  validUntil: string;
  status: CustomerCouponStatus;
  expired: boolean;
  notStarted: boolean;
  lockedOrderId: string | null;
  usedOrderId: string | null;
  createdAt: string;
  usedAt: string | null;
}

export interface PayResult {
  orderNo: string;
  status: OrderStatus;
  transactionId: string;
  idempotent: boolean;
}
