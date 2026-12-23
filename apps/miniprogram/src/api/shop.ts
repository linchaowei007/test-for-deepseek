import { request } from './http';
import type {
  Address,
  AddressPayload,
  AvailableCoupon,
  CreateOrderPayload,
  CustomerRefundPayload,
  EvidenceImageUploadResult,
  MyCoupon,
  OrderDetail,
  OrderSummary,
  PayResult,
  QuoteResponse,
  RefundRecord,
  ReverseGeocodeResult,
  StoreInfo,
  StorefrontCategory,
  StorefrontQuery,
  StorefrontResponse,
} from './types';

let cachedStoreId = '';

export async function listStores(): Promise<StoreInfo[]> {
  return request<StoreInfo[]>('/stores', { auth: false });
}

export async function getDefaultStore(): Promise<StoreInfo> {
  const stores = await listStores();
  const store = stores[0];
  if (!store) {
    throw new Error('暂无可用的门店');
  }
  cachedStoreId = store.id;
  return store;
}

export async function getDefaultStoreId(): Promise<string> {
  if (cachedStoreId) {
    return cachedStoreId;
  }
  const store = await getDefaultStore();
  return store.id;
}

export async function getStorefront(
  storeId: string,
  query: StorefrontQuery = {},
): Promise<StorefrontResponse> {
  const params: string[] = [];
  if (query.categoryId) {
    params.push(`categoryId=${encodeURIComponent(query.categoryId)}`);
  }
  if (query.keyword) {
    params.push(`keyword=${encodeURIComponent(query.keyword)}`);
  }
  if (query.page !== undefined) {
    params.push(`page=${query.page}`);
  }
  if (query.pageSize !== undefined) {
    params.push(`pageSize=${query.pageSize}`);
  }
  const search = params.length > 0 ? `?${params.join('&')}` : '';
  return request<StorefrontResponse>(
    `/stores/${encodeURIComponent(storeId)}/products${search}`,
    { auth: false },
  );
}

export async function listStorefrontCategories(
  storeId: string,
): Promise<StorefrontCategory[]> {
  return request<StorefrontCategory[]>(
    `/stores/${encodeURIComponent(storeId)}/categories`,
    { auth: false },
  );
}

export async function quoteCart(
  storeId: string,
  items: Array<{ skuId: string; quantity: number; estimatedWeightGrams?: number }>,
  customerCouponId?: string,
): Promise<QuoteResponse> {
  return request<QuoteResponse>('/cart/quote', {
    method: 'POST',
    data: customerCouponId ? { storeId, items, customerCouponId } : { storeId, items },
  });
}

export async function createOrder(
  payload: CreateOrderPayload,
  idempotencyKey: string,
): Promise<OrderDetail> {
  return request<OrderDetail>('/orders', {
    method: 'POST',
    data: payload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

export async function listOrders(): Promise<OrderSummary[]> {
  return request<OrderSummary[]>('/orders');
}

export async function getOrder(orderId: string): Promise<OrderDetail> {
  return request<OrderDetail>(`/orders/${encodeURIComponent(orderId)}`);
}

export async function cancelOrder(orderId: string): Promise<OrderDetail> {
  return request<OrderDetail>(`/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
  });
}

export async function confirmOrderReceipt(orderId: string): Promise<OrderDetail> {
  return request<OrderDetail>(`/orders/${encodeURIComponent(orderId)}/confirm-receipt`, {
    method: 'POST',
  });
}

export async function requestOrderRefund(
  orderId: string,
  payload: CustomerRefundPayload,
): Promise<RefundRecord> {
  return request<RefundRecord>(`/orders/${encodeURIComponent(orderId)}/refunds`, {
    method: 'POST',
    data: payload,
  });
}

export async function uploadRefundEvidenceImage(
  data: string,
): Promise<EvidenceImageUploadResult> {
  return request<EvidenceImageUploadResult>('/refunds/evidence-images', {
    method: 'POST',
    data: { data },
  });
}

export async function mockPay(orderId: string): Promise<PayResult> {
  return request<PayResult>('/payments/wechat/mock-pay', {
    method: 'POST',
    data: { orderId },
  });
}

export async function listAvailableCoupons(): Promise<AvailableCoupon[]> {
  return request<AvailableCoupon[]>('/coupons/available');
}

export async function listMyCoupons(): Promise<MyCoupon[]> {
  return request<MyCoupon[]>('/coupons/mine');
}

export async function claimCoupon(couponId: string): Promise<MyCoupon> {
  return request<MyCoupon>(`/coupons/${encodeURIComponent(couponId)}/claim`, {
    method: 'POST',
  });
}

export async function listAddresses(): Promise<Address[]> {
  return request<Address[]>('/addresses');
}

export async function getAddress(addressId: string): Promise<Address> {
  return request<Address>(`/addresses/${encodeURIComponent(addressId)}`);
}

export async function createAddress(payload: AddressPayload): Promise<Address> {
  return request<Address>('/addresses', {
    method: 'POST',
    data: payload,
  });
}

export async function updateAddress(
  addressId: string,
  payload: Partial<AddressPayload>,
): Promise<Address> {
  return request<Address>(`/addresses/${encodeURIComponent(addressId)}`, {
    method: 'PATCH',
    data: payload,
  });
}

export async function deleteAddress(addressId: string): Promise<{ id: string }> {
  return request<{ id: string }>(`/addresses/${encodeURIComponent(addressId)}`, {
    method: 'DELETE',
  });
}

export async function setDefaultAddress(addressId: string): Promise<Address> {
  return request<Address>(`/addresses/${encodeURIComponent(addressId)}/default`, {
    method: 'POST',
  });
}

export async function reverseGeocode(
  latitude: number,
  longitude: number,
): Promise<ReverseGeocodeResult> {
  return request<ReverseGeocodeResult>('/geo/reverse', {
    method: 'POST',
    data: { latitude, longitude },
  });
}
