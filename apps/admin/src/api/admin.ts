import { request } from './http';

export type SaleStatus = 'ON_SALE' | 'OFF_SALE';

export interface Store {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  deliveryRadiusKm: number;
  isOpen: boolean;
}

export interface AdminSku {
  id: string;
  name: string;
  priceCents: number;
  status: SaleStatus;
  stock: number;
  reserved: number;
}

export interface AdminProduct {
  id: string;
  name: string;
  description: string | null;
  status: SaleStatus;
  createdAt: string;
  skus: AdminSku[];
}

export interface CreateProductPayload {
  storeId: string;
  name: string;
  description?: string;
  skus: Array<{ name: string; priceCents: number; stock: number }>;
}

export interface UpdateSkuPayload {
  name?: string;
  priceCents?: number;
  status?: SaleStatus;
}

export interface OrderItem {
  id?: string;
  productName: string;
  skuName: string;
  unitPriceCents: number;
  quantity: number;
  subtotalCents: number;
}

export interface AdminOrder {
  id: string;
  orderNo: string;
  status: string;
  totalCents: number;
  discountCents: number;
  couponTitle?: string | null;
  receiverName: string;
  receiverPhone: string;
  createdAt: string;
  paidAt: string | null;
  items: OrderItem[];
}

export interface OrderStatusLog {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  remark: string | null;
  createdAt: string;
}

export interface OrderPayment {
  id: string;
  transactionId: string;
  provider: string;
  amountCents: number;
  status: string;
  createdAt: string;
}

export interface AdminOrderDetail extends AdminOrder {
  storeId: string;
  customerId: string;
  addressDetail: string;
  latitude: number;
  longitude: number;
  remark: string | null;
  cancelledAt: string | null;
  updatedAt: string;
  customerCouponId: string | null;
  couponTitle: string | null;
  couponThresholdCents: number | null;
  couponDiscountCents: number | null;
  items: OrderItem[];
  statusLogs: OrderStatusLog[];
  payments: OrderPayment[];
}

export type OrderTransitionTarget = 'PICKING' | 'DELIVERING' | 'COMPLETED';

export interface AdminCoupon {
  id: string;
  title: string;
  thresholdCents: number;
  discountCents: number;
  totalQuantity: number;
  claimedCount: number;
  usedCount: number;
  validFrom: string;
  validUntil: string;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
  updatedAt: string;
}

export interface CreateCouponPayload {
  title: string;
  thresholdCents: number;
  discountCents: number;
  totalQuantity: number;
  validFrom: string;
  validUntil: string;
}

export interface AdminCustomer {
  id: string;
  nickname: string | null;
  createdAt: string;
}

export const adminApi = {
  listStores(): Promise<Store[]> {
    return request<Store[]>('/admin/stores').then((res) => res.data);
  },
  listProducts(storeId: string): Promise<AdminProduct[]> {
    return request<AdminProduct[]>(`/admin/products?storeId=${encodeURIComponent(storeId)}`).then(
      (res) => res.data,
    );
  },
  createProduct(payload: CreateProductPayload): Promise<AdminProduct> {
    return request<AdminProduct>('/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  updateSku(skuId: string, payload: UpdateSkuPayload): Promise<AdminSku> {
    return request<AdminSku>(`/admin/skus/${encodeURIComponent(skuId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  setStock(payload: { storeId: string; skuId: string; stock: number }): Promise<AdminSku> {
    return request<AdminSku>('/admin/inventories', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  listOrders(): Promise<AdminOrder[]> {
    return request<AdminOrder[]>('/admin/orders').then((res) => res.data);
  },
  getOrder(orderId: string): Promise<AdminOrderDetail> {
    return request<AdminOrderDetail>(`/admin/orders/${encodeURIComponent(orderId)}`).then(
      (res) => res.data,
    );
  },
  transitionOrder(
    orderId: string,
    toStatus: OrderTransitionTarget,
  ): Promise<AdminOrderDetail> {
    return request<AdminOrderDetail>(
      `/admin/orders/${encodeURIComponent(orderId)}/transition`,
      {
        method: 'POST',
        body: JSON.stringify({ toStatus }),
      },
    ).then((res) => res.data);
  },
  listCoupons(): Promise<AdminCoupon[]> {
    return request<AdminCoupon[]>('/admin/coupons').then((res) => res.data);
  },
  createCoupon(payload: CreateCouponPayload): Promise<AdminCoupon> {
    return request<AdminCoupon>('/admin/coupons', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  updateCouponStatus(couponId: string, status: AdminCoupon['status']): Promise<AdminCoupon> {
    return request<AdminCoupon>(`/admin/coupons/${encodeURIComponent(couponId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }).then((res) => res.data);
  },
  issueCoupon(couponId: string, customerId: string): Promise<unknown> {
    return request<unknown>(`/admin/coupons/${encodeURIComponent(couponId)}/issue`, {
      method: 'POST',
      body: JSON.stringify({ customerId }),
    }).then((res) => res.data);
  },
  listCustomers(): Promise<AdminCustomer[]> {
    return request<AdminCustomer[]>('/admin/customers').then((res) => res.data);
  },
};
