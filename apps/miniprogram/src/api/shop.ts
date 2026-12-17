import { request } from './http';
import type {
  CreateOrderPayload,
  OrderDetail,
  OrderSummary,
  PayResult,
  QuoteResponse,
  StoreInfo,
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

export async function getStorefront(storeId: string): Promise<StorefrontResponse> {
  return request<StorefrontResponse>(`/stores/${encodeURIComponent(storeId)}/products`, {
    auth: false,
  });
}

export async function quoteCart(
  storeId: string,
  items: Array<{ skuId: string; quantity: number }>,
): Promise<QuoteResponse> {
  return request<QuoteResponse>('/cart/quote', {
    method: 'POST',
    data: { storeId, items },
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

export async function mockPay(orderId: string): Promise<PayResult> {
  return request<PayResult>('/payments/wechat/mock-pay', {
    method: 'POST',
    data: { orderId },
  });
}
