import type {
  CustomerCouponStatus,
  OrderStatus,
  PricingMode,
  RefundStatus,
  RefundType,
  SupplementStatus,
} from '@supermarket/shared';

export interface StoreInfo {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  deliveryRadiusKm: number;
  isOpen: boolean;
  openTime: string | null;
  closeTime: string | null;
  effectiveOpen: boolean;
}

export interface StorefrontSku {
  id: string;
  name: string;
  priceCents: number;
  pricingMode: PricingMode;
  availableStock: number;
}

export interface ProductImage {
  id?: string;
  objectKey?: string;
  url: string;
  sortOrder?: number;
}

export interface StorefrontProduct {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  images: ProductImage[];
  skus: StorefrontSku[];
}

export interface StorefrontCategory {
  id: string;
  name: string;
  sortOrder: number;
  productCount: number;
}

export interface StorefrontPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface StorefrontResponse {
  store: StoreInfo;
  products: StorefrontProduct[];
  pagination: StorefrontPagination;
}

export interface StorefrontQuery {
  categoryId?: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface QuoteLine {
  skuId: string;
  productName: string;
  skuName: string;
  productImageUrl: string | null;
  unitPriceCents: number;
  pricingMode: PricingMode;
  estimatedWeightGrams: number | null;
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
  productImageUrl?: string | null;
  unitPriceCents: number;
  quantity: number;
  subtotalCents: number;
  pricingMode?: PricingMode;
  estimatedWeightGrams?: number | null;
  actualWeightGrams?: number | null;
  actualSubtotalCents?: number | null;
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

export interface RefundEvidenceImage {
  id: string;
  objectKey: string;
  url: string;
  sortOrder: number;
}

export interface RefundRecord {
  id: string;
  refundNo: string;
  orderId: string;
  orderItemId: string | null;
  customerId: string;
  type: RefundType;
  status: RefundStatus;
  amountCents: number;
  reason: string | null;
  fromStatus: OrderStatus;
  providerRefundNo: string | null;
  evidenceImages: RefundEvidenceImage[];
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
}

export interface EvidenceImageUploadResult {
  objectKey: string;
  url: string;
  contentType: string;
  size: number;
}

export interface SupplementCharge {
  id: string;
  chargeNo: string;
  orderId: string;
  orderItemId: string;
  customerId: string;
  amountCents: number;
  status: SupplementStatus;
  providerTransactionId: string | null;
  createdAt: string;
  paidAt: string | null;
}

export type WechatSubscribeTemplate =
  | 'PAYMENT_SUCCESS'
  | 'DELIVERY_SHIPPED'
  | 'ORDER_AUTO_COMPLETED'
  | 'REFUND_COMPLETED';

export type WechatSubscribeStatus = 'PENDING' | 'SENT' | 'FAILED';

export interface WechatSubscribeMessageRecord {
  id: string;
  orderId: string;
  customerId: string;
  template: WechatSubscribeTemplate;
  templateId: string;
  title: string;
  content: string;
  page: string | null;
  data: Record<string, { value: string }>;
  status: WechatSubscribeStatus;
  provider: string;
  providerMessageId: string | null;
  openid: string | null;
  errorMessage: string | null;
  idempotencyKey: string;
  sentAt: string | null;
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
  payExpireAt: string;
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
  pickingSlipPrintedAt: string | null;
  pickingSlipReprintCount: number;
  deliveryProvider: string | null;
  deliveryOrderId: string | null;
  waybillNo: string | null;
  courierName: string | null;
  courierPhone: string | null;
  deliveryRequestedAt: string | null;
  statusLogs: OrderStatusLog[];
  payments: PaymentRecord[];
  refundOrders: RefundRecord[];
  supplements: SupplementCharge[];
  subscribeMessages: WechatSubscribeMessageRecord[];
}

export interface CreateOrderPayload {
  storeId: string;
  items: Array<{ skuId: string; quantity: number; estimatedWeightGrams?: number }>;
  address?: {
    receiverName: string;
    receiverPhone: string;
    detail: string;
    latitude: number;
    longitude: number;
  };
  addressId?: string;
  remark?: string;
  customerCouponId?: string;
}

export interface Address {
  id: string;
  customerId: string;
  receiverName: string;
  receiverPhone: string;
  province: string;
  city: string;
  district: string;
  detail: string;
  fullAddress: string;
  latitude: number;
  longitude: number;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AddressPayload {
  receiverName: string;
  receiverPhone: string;
  province: string;
  city: string;
  district: string;
  detail: string;
  latitude: number;
  longitude: number;
  isDefault?: boolean;
}

export interface ReverseGeocodeResult {
  province: string;
  city: string;
  district: string;
  detail: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
}

export interface CustomerRefundPayload {
  cancelAndRefund?: boolean;
  amountCents?: number;
  reason?: string;
  evidenceObjectKeys?: string[];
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
  autoRefundNo?: string;
}
