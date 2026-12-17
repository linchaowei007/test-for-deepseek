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
  items: OrderItem[];
  statusLogs: OrderStatusLog[];
  payments: OrderPayment[];
}

export type OrderTransitionTarget = 'PICKING' | 'DELIVERING' | 'COMPLETED';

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
};
