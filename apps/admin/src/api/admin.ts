import type {
  PricingMode,
  RefundStatus,
  RefundType,
  SupplementStatus,
} from '@supermarket/shared';
import { request } from './http';

export type SaleStatus = 'ON_SALE' | 'OFF_SALE';

export type AdminRole = 'ADMIN' | 'STAFF';

export interface AdminPrincipal {
  id: string;
  username: string;
  role: AdminRole;
}

export interface AdminAccount {
  id: string;
  username: string;
  role: AdminRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminLoginResult {
  token: string;
  admin: AdminPrincipal;
  expiresAt: string;
}

export interface Store {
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

export interface UpdateStorePayload {
  isOpen?: boolean;
  deliveryRadiusKm?: number;
  openTime?: string | null;
  closeTime?: string | null;
}

export interface AdminSku {
  id: string;
  name: string;
  priceCents: number;
  pricingMode: PricingMode;
  status: SaleStatus;
  stock: number;
  reserved: number;
}

export interface AdminProductImage {
  id: string;
  objectKey: string;
  url: string;
  sortOrder: number;
}

export interface UploadedProductImage {
  id?: string;
  objectKey: string;
  url: string;
}

export interface DiscardImagesResult {
  deleted: string[];
  retained: string[];
}

export interface AdminCategory {
  id: string;
  name: string;
  sortOrder: number;
  enabled: boolean;
  productCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductCategorySummary {
  id: string;
  name: string;
  enabled: boolean;
}

export interface CreateCategoryPayload {
  name: string;
  sortOrder?: number;
  enabled?: boolean;
}

export interface UpdateCategoryPayload {
  name?: string;
  sortOrder?: number;
  enabled?: boolean;
}

export interface DeleteCategoryResult {
  id: string;
  name: string;
  uncategorizedProductCount: number;
}

export interface AdminProduct {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  category: ProductCategorySummary | null;
  status: SaleStatus;
  createdAt: string;
  images: AdminProductImage[];
  skus: AdminSku[];
}

export interface CreateProductPayload {
  storeId: string;
  name: string;
  description?: string;
  categoryId?: string | null;
  imageObjectKeys?: string[];
  skus: Array<{
    name: string;
    priceCents: number;
    pricingMode?: PricingMode;
    stock: number;
  }>;
}

export interface UpdateProductPayload {
  name?: string;
  description?: string;
  categoryId?: string | null;
  status?: SaleStatus;
  imageObjectKeys?: string[];
}

export interface UploadImageResult {
  objectKey: string;
  url: string;
  contentType: string;
  size: number;
}

export interface UpdatedProduct {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  category: ProductCategorySummary | null;
  status: SaleStatus;
  updatedAt: string;
  images: AdminProductImage[];
}

export interface UpdateSkuPayload {
  name?: string;
  priceCents?: number;
  pricingMode?: PricingMode;
  status?: SaleStatus;
}

export interface OrderItem {
  id?: string;
  productName: string;
  skuName: string;
  unitPriceCents: number;
  quantity: number;
  subtotalCents: number;
  pricingMode?: PricingMode;
  estimatedWeightGrams?: number | null;
  actualWeightGrams?: number | null;
  actualSubtotalCents?: number | null;
  weightRecordedAt?: string | null;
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
  payExpireAt: string;
  paidAt: string | null;
  pickingSlipPrintedAt: string | null;
  pickingSlipReprintCount: number;
  deliveryProvider: string | null;
  deliveryOrderId: string | null;
  waybillNo: string | null;
  courierName: string | null;
  courierPhone: string | null;
  deliveryRequestedAt: string | null;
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
  fromStatus: string;
  providerRefundNo: string | null;
  evidenceImages: RefundEvidenceImage[];
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
}

export interface AdminRefund extends RefundRecord {
  order: {
    id: string;
    orderNo: string;
    status: string;
    totalCents: number;
    discountCents: number;
    customerId: string;
    receiverName: string;
  };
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

export interface WeighingResult {
  orderId: string;
  orderItemId: string;
  estimatedWeightGrams: number;
  actualWeightGrams: number;
  estimatedSubtotalCents: number;
  actualSubtotalCents: number;
  differenceCents: number;
  refund: RefundRecord | null;
  supplement: SupplementCharge | null;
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
  refundOrders: RefundRecord[];
  supplements: SupplementCharge[];
}

export type OrderTransitionTarget = 'PICKING' | 'DELIVERING' | 'COMPLETED';

export interface PickingSlipItem {
  productName: string;
  skuName: string;
  quantity: number;
  pricingMode: PricingMode;
  unitPriceCents: number;
  estimatedWeightGrams: number | null;
  actualWeightGrams: number | null;
}

export interface PickingSlip {
  storeName: string;
  storeAddress: string;
  orderNo: string;
  createdAt: string;
  paidAt: string | null;
  receiverName: string;
  receiverPhone: string;
  addressDetail: string;
  remark: string | null;
  items: PickingSlipItem[];
}

export interface PickingSlipPrintResult {
  order: AdminOrderDetail;
  slip: PickingSlip;
  print: {
    provider: string;
    jobId: string;
    printedAt: string;
    isReprint: boolean;
    printCount: number;
    reprintCount: number;
  };
}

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
  login(username: string, password: string): Promise<AdminLoginResult> {
    return request<AdminLoginResult>('/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
      auth: false,
    }).then((res) => res.data);
  },
  me(): Promise<AdminPrincipal> {
    return request<AdminPrincipal>('/admin/auth/me').then((res) => res.data);
  },
  changePassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<{ updated: boolean }> {
    return request<{ updated: boolean }>('/admin/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }).then((res) => res.data);
  },
  listAccounts(): Promise<AdminAccount[]> {
    return request<AdminAccount[]>('/admin/accounts').then((res) => res.data);
  },
  createAccount(payload: {
    username: string;
    password: string;
    role: AdminRole;
  }): Promise<AdminAccount> {
    return request<AdminAccount>('/admin/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  updateAccount(
    accountId: string,
    payload: { role?: AdminRole; isActive?: boolean },
  ): Promise<AdminAccount> {
    return request<AdminAccount>(`/admin/accounts/${encodeURIComponent(accountId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  resetAccountPassword(
    accountId: string,
    newPassword: string,
  ): Promise<{ updated: boolean }> {
    return request<{ updated: boolean }>(
      `/admin/accounts/${encodeURIComponent(accountId)}/reset-password`,
      {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      },
    ).then((res) => res.data);
  },
  listStores(): Promise<Store[]> {
    return request<Store[]>('/admin/stores').then((res) => res.data);
  },
  updateStore(storeId: string, payload: UpdateStorePayload): Promise<Store> {
    return request<Store>(`/admin/stores/${encodeURIComponent(storeId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  listCategories(): Promise<AdminCategory[]> {
    return request<AdminCategory[]>('/admin/categories').then((res) => res.data);
  },
  createCategory(payload: CreateCategoryPayload): Promise<AdminCategory> {
    return request<AdminCategory>('/admin/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  updateCategory(
    categoryId: string,
    payload: UpdateCategoryPayload,
  ): Promise<AdminCategory> {
    return request<AdminCategory>(`/admin/categories/${encodeURIComponent(categoryId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  deleteCategory(categoryId: string): Promise<DeleteCategoryResult> {
    return request<DeleteCategoryResult>(
      `/admin/categories/${encodeURIComponent(categoryId)}`,
      { method: 'DELETE' },
    ).then((res) => res.data);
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
  updateProduct(productId: string, payload: UpdateProductPayload): Promise<UpdatedProduct> {
    return request<UpdatedProduct>(`/admin/products/${encodeURIComponent(productId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  uploadImage(data: string): Promise<UploadImageResult> {
    return request<UploadImageResult>('/admin/uploads/images', {
      method: 'POST',
      body: JSON.stringify({ data }),
    }).then((res) => res.data);
  },
  discardImages(objectKeys: string[]): Promise<DiscardImagesResult> {
    return request<DiscardImagesResult>('/admin/uploads/images', {
      method: 'DELETE',
      body: JSON.stringify({ objectKeys }),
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
  printPickingSlip(orderId: string): Promise<PickingSlipPrintResult> {
    return request<PickingSlipPrintResult>(
      `/admin/orders/${encodeURIComponent(orderId)}/picking-slip/print`,
      { method: 'POST' },
    ).then((res) => res.data);
  },
  recordActualWeight(
    orderId: string,
    itemId: string,
    actualWeightGrams: number,
  ): Promise<WeighingResult> {
    return request<WeighingResult>(
      `/admin/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/weight`,
      {
        method: 'POST',
        body: JSON.stringify({ actualWeightGrams }),
      },
    ).then((res) => res.data);
  },
  collectSupplement(chargeId: string): Promise<SupplementCharge & { idempotent: boolean }> {
    return request<SupplementCharge & { idempotent: boolean }>(
      `/admin/supplements/${encodeURIComponent(chargeId)}/mock-pay`,
      { method: 'POST' },
    ).then((res) => res.data);
  },
  listRefunds(status?: RefundStatus): Promise<AdminRefund[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return request<AdminRefund[]>(`/admin/refunds${query}`).then((res) => res.data);
  },
  getRefund(refundId: string): Promise<AdminRefund> {
    return request<AdminRefund>(`/admin/refunds/${encodeURIComponent(refundId)}`).then(
      (res) => res.data,
    );
  },
  createRefund(payload: {
    orderId: string;
    amountCents: number;
    reason?: string;
  }): Promise<RefundRecord> {
    return request<RefundRecord>('/admin/refunds', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((res) => res.data);
  },
  approveRefund(refundId: string): Promise<RefundRecord> {
    return request<RefundRecord>(`/admin/refunds/${encodeURIComponent(refundId)}/approve`, {
      method: 'POST',
    }).then((res) => res.data);
  },
  rejectRefund(refundId: string, reason?: string): Promise<RefundRecord> {
    return request<RefundRecord>(`/admin/refunds/${encodeURIComponent(refundId)}/reject`, {
      method: 'POST',
      body: JSON.stringify(reason ? { reason } : {}),
    }).then((res) => res.data);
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
