<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { formatPrice, type PricingMode } from '@supermarket/shared';
import AdminLogin from './AdminLogin.vue';
import ProductImageManager from './components/ProductImageManager.vue';
import {
  ADMIN_UNAUTHORIZED_EVENT,
  clearAdminToken,
  getAdminToken,
  setAdminToken,
} from './auth';
import { resolveAssetUrl } from './api/http';
import {
  adminApi,
  type AdminAccount,
  type AdminCategory,
  type AdminCoupon,
  type AdminCustomer,
  type AdminLoginResult,
  type AdminOrder,
  type AdminOrderDetail,
  type AdminPrincipal,
  type AdminProduct,
  type AdminProductImage,
  type AdminRefund,
  type AdminRole,
  type AdminSku,
  type OrderItem,
  type OrderTransitionTarget,
  type PickingSlipPrintResult,
  type RefundEvidenceImage,
  type SaleStatus,
  type Store,
  type SupplementCharge,
  type UploadedProductImage,
} from './api/admin';

interface SkuRow {
  productId: string;
  productName: string;
  description: string | null;
  categoryName: string;
  images: AdminProductImage[];
  sku: AdminSku;
  isFirstSku: boolean;
}

const currentAdmin = ref<AdminPrincipal | null>(null);
const bootstrapping = ref(true);
const activeTab = ref('products');
const isAdmin = computed(() => currentAdmin.value?.role === 'ADMIN');
const stores = ref<Store[]>([]);
const selectedStoreId = ref('');
const products = ref<AdminProduct[]>([]);
const categories = ref<AdminCategory[]>([]);
const orders = ref<AdminOrder[]>([]);
const coupons = ref<AdminCoupon[]>([]);
const customers = ref<AdminCustomer[]>([]);
const refunds = ref<AdminRefund[]>([]);
const accounts = ref<AdminAccount[]>([]);
const loadingProducts = ref(false);
const loadingCategories = ref(false);
const loadingOrders = ref(false);
const loadingCoupons = ref(false);
const loadingRefunds = ref(false);
const loadingAccounts = ref(false);

const skuRows = computed<SkuRow[]>(() =>
  products.value.flatMap((product) =>
    product.skus.map((sku, index) => ({
      productId: product.id,
      productName: product.name,
      description: product.description,
      categoryName: product.category?.name ?? '未分类',
      images: product.images ?? [],
      sku,
      isFirstSku: index === 0,
    })),
  ),
);

const selectedStore = computed(() =>
  stores.value.find((store) => store.id === selectedStoreId.value),
);

function formatStoreHours(store: Store): string {
  return store.openTime && store.closeTime
    ? `${store.openTime}–${store.closeTime}`
    : '全天营业';
}

const storeConfigDialogVisible = ref(false);
const savingStore = ref(false);
const storeConfigForm = reactive({
  isOpen: true,
  deliveryRadiusKm: 3,
  openTime: '',
  closeTime: '',
});

function openStoreConfigDialog(): void {
  const store = selectedStore.value;
  if (!store) {
    return;
  }
  storeConfigForm.isOpen = store.isOpen;
  storeConfigForm.deliveryRadiusKm = store.deliveryRadiusKm;
  storeConfigForm.openTime = store.openTime ?? '';
  storeConfigForm.closeTime = store.closeTime ?? '';
  storeConfigDialogVisible.value = true;
}

async function submitStoreConfig(): Promise<void> {
  const store = selectedStore.value;
  if (!store) {
    return;
  }
  const openTime = storeConfigForm.openTime.trim();
  const closeTime = storeConfigForm.closeTime.trim();
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (Boolean(openTime) !== Boolean(closeTime)) {
    ElMessage.warning('营业开始和结束时间必须同时填写，或同时留空表示全天营业');
    return;
  }
  if (openTime && (!timePattern.test(openTime) || !timePattern.test(closeTime))) {
    ElMessage.warning('营业时间格式必须为 HH:mm');
    return;
  }
  if (openTime && openTime === closeTime) {
    ElMessage.warning('营业开始和结束时间不能相同');
    return;
  }
  savingStore.value = true;
  try {
    await adminApi.updateStore(store.id, {
      isOpen: storeConfigForm.isOpen,
      deliveryRadiusKm: storeConfigForm.deliveryRadiusKm,
      openTime: openTime || null,
      closeTime: closeTime || null,
    });
    ElMessage.success('门店配置已更新');
    storeConfigDialogVisible.value = false;
    await loadStores();
  } catch (error) {
    showError(error, '更新门店配置失败');
  } finally {
    savingStore.value = false;
  }
}

function showError(error: unknown, fallback: string, prefix?: string): void {
  if (!currentAdmin.value && !getAdminToken()) {
    return;
  }
  const detail = error instanceof Error && error.message ? error.message : fallback;
  ElMessage.error({
    message: prefix ? `${prefix}：${detail}` : detail,
    duration: prefix ? 5000 : undefined,
    showClose: Boolean(prefix),
  });
}

async function loadStores(): Promise<void> {
  try {
    stores.value = await adminApi.listStores();
    if (!selectedStoreId.value && stores.value.length > 0) {
      selectedStoreId.value = stores.value[0]?.id ?? '';
    }
    if (selectedStoreId.value) {
      await loadProducts();
    }
  } catch (error) {
    showError(error, '加载门店失败');
  }
}

async function loadProducts(): Promise<void> {
  if (!selectedStoreId.value) {
    products.value = [];
    return;
  }
  loadingProducts.value = true;
  try {
    products.value = await adminApi.listProducts(selectedStoreId.value);
  } catch (error) {
    showError(error, '加载商品失败');
  } finally {
    loadingProducts.value = false;
  }
}

async function loadCategories(): Promise<void> {
  if (!isAdmin.value) {
    categories.value = [];
    return;
  }
  loadingCategories.value = true;
  try {
    categories.value = await adminApi.listCategories();
  } catch (error) {
    showError(error, '加载分类失败');
  } finally {
    loadingCategories.value = false;
  }
}

async function loadOrders(): Promise<void> {
  loadingOrders.value = true;
  try {
    orders.value = await adminApi.listOrders();
  } catch (error) {
    showError(error, '加载订单失败');
  } finally {
    loadingOrders.value = false;
  }
}

async function loadCoupons(): Promise<void> {
  loadingCoupons.value = true;
  try {
    coupons.value = await adminApi.listCoupons();
  } catch (error) {
    showError(error, '加载优惠券失败');
  } finally {
    loadingCoupons.value = false;
  }
}

async function loadRefunds(): Promise<void> {
  if (!isAdmin.value) {
    refunds.value = [];
    return;
  }
  loadingRefunds.value = true;
  try {
    refunds.value = await adminApi.listRefunds();
  } catch (error) {
    showError(error, '加载退款单失败');
  } finally {
    loadingRefunds.value = false;
  }
}

async function loadAccounts(): Promise<void> {
  if (!isAdmin.value) {
    accounts.value = [];
    return;
  }
  loadingAccounts.value = true;
  try {
    accounts.value = await adminApi.listAccounts();
  } catch (error) {
    showError(error, '加载管理员账号失败');
  } finally {
    loadingAccounts.value = false;
  }
}

function orderPayableCents(order: { totalCents: number; discountCents: number }): number {
  return order.totalCents - order.discountCents;
}

function toDateTimeInput(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function toIsoDateTime(value: string): string {
  const parsed = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('时间格式不正确');
  }
  return parsed.toISOString();
}

const createCouponDialogVisible = ref(false);
const creatingCoupon = ref(false);
const createCouponForm = reactive({
  title: '',
  thresholdCents: 3000,
  discountCents: 500,
  totalQuantity: 100,
  validFrom: '',
  validUntil: '',
});

function openCreateCouponDialog(): void {
  const now = new Date();
  const end = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  createCouponForm.title = '';
  createCouponForm.thresholdCents = 3000;
  createCouponForm.discountCents = 500;
  createCouponForm.totalQuantity = 100;
  createCouponForm.validFrom = toDateTimeInput(now);
  createCouponForm.validUntil = toDateTimeInput(end);
  createCouponDialogVisible.value = true;
}

async function submitCreateCoupon(): Promise<void> {
  if (!createCouponForm.title.trim()) {
    ElMessage.warning('请填写优惠券标题');
    return;
  }
  if (
    createCouponForm.thresholdCents < 1 ||
    createCouponForm.discountCents < 1 ||
    createCouponForm.discountCents >= createCouponForm.thresholdCents
  ) {
    ElMessage.warning('优惠金额必须大于 0 且小于门槛金额');
    return;
  }
  if (!createCouponForm.validFrom || !createCouponForm.validUntil) {
    ElMessage.warning('请选择生效和失效时间');
    return;
  }
  creatingCoupon.value = true;
  try {
    await adminApi.createCoupon({
      title: createCouponForm.title.trim(),
      thresholdCents: createCouponForm.thresholdCents,
      discountCents: createCouponForm.discountCents,
      totalQuantity: createCouponForm.totalQuantity,
      validFrom: toIsoDateTime(createCouponForm.validFrom),
      validUntil: toIsoDateTime(createCouponForm.validUntil),
    });
    ElMessage.success('优惠券已创建');
    createCouponDialogVisible.value = false;
    await loadCoupons();
  } catch (error) {
    showError(error, '创建优惠券失败');
  } finally {
    creatingCoupon.value = false;
  }
}

const updatingCouponId = ref('');
async function toggleCouponStatus(coupon: AdminCoupon): Promise<void> {
  const nextStatus = coupon.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
  try {
    await ElMessageBox.confirm(
      `确认${nextStatus === 'ACTIVE' ? '启用' : '停用'}优惠券「${coupon.title}」吗？`,
      '优惠券状态',
      { type: 'warning', confirmButtonText: '确认', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }

  updatingCouponId.value = coupon.id;
  try {
    await adminApi.updateCouponStatus(coupon.id, nextStatus);
    ElMessage.success(nextStatus === 'ACTIVE' ? '优惠券已启用' : '优惠券已停用');
    await loadCoupons();
  } catch (error) {
    showError(error, '更新优惠券状态失败');
  } finally {
    updatingCouponId.value = '';
  }
}

const issueDialogVisible = ref(false);
const issuingCoupon = ref(false);
const issueForm = reactive({
  couponId: '',
  couponTitle: '',
  customerId: '',
});

async function openIssueDialog(coupon: AdminCoupon): Promise<void> {
  issueForm.couponId = coupon.id;
  issueForm.couponTitle = coupon.title;
  issueForm.customerId = '';
  try {
    customers.value = await adminApi.listCustomers();
  } catch (error) {
    showError(error, '加载顾客列表失败');
    return;
  }
  issueDialogVisible.value = true;
}

async function submitIssueCoupon(): Promise<void> {
  if (!issueForm.customerId) {
    ElMessage.warning('请选择顾客');
    return;
  }
  issuingCoupon.value = true;
  try {
    await adminApi.issueCoupon(issueForm.couponId, issueForm.customerId);
    ElMessage.success('优惠券已发放');
    issueDialogVisible.value = false;
    await loadCoupons();
  } catch (error) {
    showError(error, '发放优惠券失败');
  } finally {
    issuingCoupon.value = false;
  }
}

const categoryDialogVisible = ref(false);
const savingCategory = ref(false);
const deletingCategoryId = ref('');
const categoryForm = reactive({
  categoryId: '',
  name: '',
  sortOrder: 0,
  enabled: true,
});

function openCreateCategoryDialog(): void {
  categoryForm.categoryId = '';
  categoryForm.name = '';
  categoryForm.sortOrder = 0;
  categoryForm.enabled = true;
  categoryDialogVisible.value = true;
}

function openEditCategoryDialog(category: AdminCategory): void {
  categoryForm.categoryId = category.id;
  categoryForm.name = category.name;
  categoryForm.sortOrder = category.sortOrder;
  categoryForm.enabled = category.enabled;
  categoryDialogVisible.value = true;
}

async function submitCategory(): Promise<void> {
  if (!categoryForm.name.trim()) {
    ElMessage.warning('请填写分类名称');
    return;
  }
  savingCategory.value = true;
  try {
    if (categoryForm.categoryId) {
      await adminApi.updateCategory(categoryForm.categoryId, {
        name: categoryForm.name.trim(),
        sortOrder: categoryForm.sortOrder,
        enabled: categoryForm.enabled,
      });
      ElMessage.success('分类已更新');
    } else {
      await adminApi.createCategory({
        name: categoryForm.name.trim(),
        sortOrder: categoryForm.sortOrder,
        enabled: categoryForm.enabled,
      });
      ElMessage.success('分类已创建');
    }
    categoryDialogVisible.value = false;
    await Promise.all([loadCategories(), loadProducts()]);
  } catch (error) {
    showError(error, '保存分类失败');
  } finally {
    savingCategory.value = false;
  }
}

async function deleteCategory(category: AdminCategory): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认删除分类「${category.name}」吗？删除后商品会保留，并自动改为未分类。`,
      '删除分类',
      { type: 'warning', confirmButtonText: '确认删除', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  deletingCategoryId.value = category.id;
  try {
    const result = await adminApi.deleteCategory(category.id);
    ElMessage.success(
      result.uncategorizedProductCount > 0
        ? `分类已删除，${result.uncategorizedProductCount} 个商品已改为未分类`
        : '分类已删除',
    );
    await Promise.all([loadCategories(), loadProducts()]);
  } catch (error) {
    showError(error, '删除分类失败');
  } finally {
    deletingCategoryId.value = '';
  }
}

const createDialogVisible = ref(false);
const creating = ref(false);
const createImages = ref<UploadedProductImage[]>([]);
const createForm = reactive({
  name: '',
  description: '',
  categoryId: '',
  skuName: '',
  priceCents: 100,
  pricingMode: 'PIECE' as PricingMode,
  stock: 10,
});

async function discardUnsavedImages(images: UploadedProductImage[]): Promise<void> {
  const objectKeys = images.filter((image) => !image.id).map((image) => image.objectKey);
  if (objectKeys.length === 0) {
    return;
  }
  try {
    await adminApi.discardImages(objectKeys);
  } catch {
    // 清理失败不阻塞界面，可由孤儿清理脚本兜底
  }
}

function handleImageRemoved(image: UploadedProductImage): void {
  void discardUnsavedImages([image]);
}

function handleCreateDialogClosed(): void {
  const unsaved = createImages.value;
  createImages.value = [];
  void discardUnsavedImages(unsaved);
}

function handleProductEditDialogClosed(): void {
  const unsaved = productEditImages.value.filter((image) => !image.id);
  productEditImages.value = [];
  void discardUnsavedImages(unsaved);
}

function openCreateDialog(): void {
  if (!selectedStoreId.value) {
    ElMessage.warning('请先选择门店');
    return;
  }
  createForm.name = '';
  createForm.description = '';
  createForm.categoryId = '';
  createForm.skuName = '';
  createForm.priceCents = 100;
  createForm.pricingMode = 'PIECE';
  createForm.stock = 10;
  createImages.value = [];
  createDialogVisible.value = true;
}

async function submitCreate(): Promise<void> {
  if (!selectedStoreId.value) {
    return;
  }
  if (!createForm.name.trim() || !createForm.skuName.trim()) {
    ElMessage.warning('请填写商品名称和规格名称');
    return;
  }
  creating.value = true;
  try {
    await adminApi.createProduct({
      storeId: selectedStoreId.value,
      name: createForm.name.trim(),
      description: createForm.description.trim() || undefined,
      categoryId: createForm.categoryId || null,
      imageObjectKeys: createImages.value.map((image) => image.objectKey),
      skus: [
        {
          name: createForm.skuName.trim(),
          priceCents: createForm.priceCents,
          pricingMode: createForm.pricingMode,
          stock: createForm.stock,
        },
      ],
    });
    ElMessage.success('商品已创建');
    createImages.value = [];
    createDialogVisible.value = false;
    await loadProducts();
  } catch (error) {
    showError(error, '创建商品失败');
  } finally {
    creating.value = false;
  }
}

const productEditDialogVisible = ref(false);
const savingProduct = ref(false);
const productEditImages = ref<UploadedProductImage[]>([]);
const productEditForm = reactive({
  productId: '',
  name: '',
  description: '',
  categoryId: '',
});

function openProductEditDialog(row: SkuRow): void {
  const product = products.value.find((item) => item.id === row.productId);
  if (!product) {
    return;
  }
  productEditForm.productId = product.id;
  productEditForm.name = product.name;
  productEditForm.description = product.description ?? '';
  productEditForm.categoryId = product.categoryId ?? '';
  productEditImages.value = (product.images ?? []).map((image) => ({
    id: image.id,
    objectKey: image.objectKey,
    url: image.url,
  }));
  productEditDialogVisible.value = true;
}

async function submitProductEdit(): Promise<void> {
  if (!productEditForm.name.trim()) {
    ElMessage.warning('请填写商品名称');
    return;
  }
  savingProduct.value = true;
  try {
    await adminApi.updateProduct(productEditForm.productId, {
      name: productEditForm.name.trim(),
      description: productEditForm.description.trim(),
      categoryId: productEditForm.categoryId || null,
      imageObjectKeys: productEditImages.value.map((image) => image.objectKey),
    });
    ElMessage.success('商品已更新');
    productEditImages.value = [];
    productEditDialogVisible.value = false;
    await loadProducts();
  } catch (error) {
    showError(error, '更新商品失败');
  } finally {
    savingProduct.value = false;
  }
}

const editDialogVisible = ref(false);
const savingEdit = ref(false);
const editForm = reactive({
  skuId: '',
  productName: '',
  name: '',
  priceCents: 0,
  pricingMode: 'PIECE' as PricingMode,
  status: 'ON_SALE' as SaleStatus,
});

function openEditDialog(row: SkuRow): void {
  editForm.skuId = row.sku.id;
  editForm.productName = row.productName;
  editForm.name = row.sku.name;
  editForm.priceCents = row.sku.priceCents;
  editForm.pricingMode = row.sku.pricingMode;
  editForm.status = row.sku.status;
  editDialogVisible.value = true;
}

async function submitEdit(): Promise<void> {
  if (!editForm.name.trim()) {
    ElMessage.warning('请填写规格名称');
    return;
  }
  savingEdit.value = true;
  try {
    await adminApi.updateSku(editForm.skuId, {
      name: editForm.name.trim(),
      priceCents: editForm.priceCents,
      pricingMode: editForm.pricingMode,
      status: editForm.status,
    });
    ElMessage.success('SKU 已更新');
    editDialogVisible.value = false;
    await loadProducts();
  } catch (error) {
    showError(error, '更新 SKU 失败');
  } finally {
    savingEdit.value = false;
  }
}

const stockDialogVisible = ref(false);
const savingStock = ref(false);
const stockForm = reactive({
  skuId: '',
  productName: '',
  skuName: '',
  stock: 0,
  reserved: 0,
});

function openStockDialog(row: SkuRow): void {
  stockForm.skuId = row.sku.id;
  stockForm.productName = row.productName;
  stockForm.skuName = row.sku.name;
  stockForm.stock = row.sku.stock;
  stockForm.reserved = row.sku.reserved;
  stockDialogVisible.value = true;
}

async function submitStock(): Promise<void> {
  if (!selectedStoreId.value) {
    return;
  }
  savingStock.value = true;
  try {
    await adminApi.setStock({
      storeId: selectedStoreId.value,
      skuId: stockForm.skuId,
      stock: stockForm.stock,
    });
    ElMessage.success('库存已更新');
    stockDialogVisible.value = false;
    await loadProducts();
  } catch (error) {
    showError(error, '更新库存失败');
  } finally {
    savingStock.value = false;
  }
}

const orderStatusLabels: Record<string, string> = {
  PENDING_PAYMENT: '待支付',
  PAID: '已支付',
  PICKING: '拣货中',
  DELIVERING: '配送中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REFUNDING: '退款中',
  REFUNDED: '已退款',
};

type TagType = 'primary' | 'success' | 'info' | 'warning' | 'danger';

function statusLabel(status: string): string {
  return orderStatusLabels[status] ?? status;
}

function statusTagType(status: string): TagType {
  switch (status) {
    case 'PAID':
      return 'primary';
    case 'PICKING':
      return 'warning';
    case 'DELIVERING':
      return 'primary';
    case 'COMPLETED':
      return 'success';
    case 'CANCELLED':
    case 'REFUNDED':
      return 'info';
    case 'REFUNDING':
      return 'danger';
    default:
      return 'warning';
  }
}

function formatDateTime(value: string | null): string {
  if (!value) {
    return '-';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(value));
}

const refundTypeLabels: Record<string, string> = {
  CUSTOMER_CANCEL: '取消退款',
  AFTER_SALE: '售后退款',
  WEIGHT_DIFFERENCE: '称重退差',
  LATE_PAYMENT: '取消后到账退款',
};

const refundStatusLabels: Record<string, string> = {
  PENDING: '待处理',
  SUCCESS: '退款成功',
  FAILED: '退款失败',
};

function refundTypeLabel(type: string): string {
  return refundTypeLabels[type] ?? type;
}

function refundStatusLabel(status: string): string {
  return refundStatusLabels[status] ?? status;
}

function refundStatusTagType(status: string): TagType {
  switch (status) {
    case 'SUCCESS':
      return 'success';
    case 'FAILED':
      return 'danger';
    default:
      return 'warning';
  }
}

const REFUND_PENDING_OVERDUE_HOURS = 24;

function isRefundOverdue(refund: AdminRefund): boolean {
  return (
    refund.status === 'PENDING' &&
    Date.now() - new Date(refund.createdAt).getTime() >=
      REFUND_PENDING_OVERDUE_HOURS * 60 * 60 * 1000
  );
}

const overduePendingRefunds = computed(() => refunds.value.filter(isRefundOverdue));

function pricingModeLabel(mode?: PricingMode): string {
  return mode === 'WEIGHT' ? '称重（元/500g）' : '计件';
}

function isPayExpired(order: { status: string; payExpireAt: string }): boolean {
  return order.status === 'PENDING_PAYMENT' && new Date(order.payExpireAt).getTime() <= Date.now();
}

function payDeadlineText(order: { status: string; payExpireAt: string }): string {
  if (order.status !== 'PENDING_PAYMENT') {
    return '-';
  }
  return `${formatDateTime(order.payExpireAt)}${isPayExpired(order) ? '（已超时）' : ''}`;
}

function nextTransition(status: string): { toStatus: OrderTransitionTarget; label: string } | null {
  switch (status) {
    case 'PAID':
      return { toStatus: 'PICKING', label: '开始拣货' };
    case 'PICKING':
      return { toStatus: 'DELIVERING', label: '发货' };
    case 'DELIVERING':
      return { toStatus: 'COMPLETED', label: '完成' };
    default:
      return null;
  }
}

const deliveryProviderLabels: Record<string, string> = {
  DELIVERY_MOCK: '同城配送（Mock）',
};

function deliveryProviderLabel(provider: string | null | undefined): string {
  if (!provider) {
    return '-';
  }
  return deliveryProviderLabels[provider] ?? provider;
}

const transitioningId = ref('');
const detailVisible = ref(false);
const loadingDetail = ref(false);
const orderDetail = ref<AdminOrderDetail | null>(null);
const weightInputs = reactive<Record<string, number>>({});
const weighingItemId = ref('');
const collectingChargeId = ref('');
const printingOrderId = ref('');
const pickingSlipVisible = ref(false);
const pickingSlipResult = ref<PickingSlipPrintResult | null>(null);

async function loadOrderDetail(orderId: string): Promise<void> {
  loadingDetail.value = true;
  try {
    orderDetail.value = await adminApi.getOrder(orderId);
    for (const item of orderDetail.value.items) {
      if (item.id && item.pricingMode === 'WEIGHT') {
        weightInputs[item.id] = item.actualWeightGrams ?? item.estimatedWeightGrams ?? 500;
      }
    }
  } catch (error) {
    showError(error, '加载订单详情失败');
  } finally {
    loadingDetail.value = false;
  }
}

async function openOrderDetail(order: AdminOrder): Promise<void> {
  detailVisible.value = true;
  orderDetail.value = null;
  await loadOrderDetail(order.id);
}

async function submitActualWeight(item: OrderItem): Promise<void> {
  if (!orderDetail.value || !item.id) {
    return;
  }
  const actualWeightGrams = weightInputs[item.id];
  if (!actualWeightGrams || actualWeightGrams < 1) {
    ElMessage.warning('请输入有效的实际重量（克）');
    return;
  }
  weighingItemId.value = item.id;
  try {
    const result = await adminApi.recordActualWeight(
      orderDetail.value.id,
      item.id,
      actualWeightGrams,
    );
    if (result.differenceCents < 0) {
      ElMessage.success(`已生成退差退款单：${formatPrice(-result.differenceCents)}`);
    } else if (result.differenceCents > 0) {
      ElMessage.success(`已生成补差单：${formatPrice(result.differenceCents)}，请收取补差`);
    } else {
      ElMessage.success('称重一致，无需退补差价');
    }
    await loadOrderDetail(orderDetail.value.id);
    await Promise.all(isAdmin.value ? [loadOrders(), loadRefunds()] : [loadOrders()]);
  } catch (error) {
    showError(error, '录入实际重量失败');
  } finally {
    weighingItemId.value = '';
  }
}

async function collectSupplement(charge: SupplementCharge): Promise<void> {
  if (!orderDetail.value) {
    return;
  }
  collectingChargeId.value = charge.id;
  try {
    await adminApi.collectSupplement(charge.id);
    ElMessage.success('补差已收款（Mock）');
    await loadOrderDetail(orderDetail.value.id);
    await loadOrders();
  } catch (error) {
    showError(error, '收取补差失败');
  } finally {
    collectingChargeId.value = '';
  }
}

async function refreshAfterRefundChange(orderId?: string): Promise<void> {
  await Promise.all(isAdmin.value ? [loadOrders(), loadRefunds()] : [loadOrders()]);
  if (detailVisible.value && orderDetail.value && (!orderId || orderDetail.value.id === orderId)) {
    await loadOrderDetail(orderDetail.value.id);
  }
}

const refundActionId = ref('');
const refundDetailVisible = ref(false);
const loadingRefundDetail = ref(false);
const refundDetail = ref<AdminRefund | null>(null);

async function openRefundDetail(refund: AdminRefund): Promise<void> {
  refundDetailVisible.value = true;
  refundDetail.value = null;
  loadingRefundDetail.value = true;
  try {
    refundDetail.value = await adminApi.getRefund(refund.id);
  } catch (error) {
    refundDetailVisible.value = false;
    showError(error, '加载退款详情失败');
  } finally {
    loadingRefundDetail.value = false;
  }
}

const createRefundDialogVisible = ref(false);
const creatingRefund = ref(false);
const createRefundForm = reactive({
  orderId: '',
  amountCents: 100,
  reason: '',
});

function openCreateRefundDialog(): void {
  createRefundForm.orderId = '';
  createRefundForm.amountCents = 100;
  createRefundForm.reason = '';
  createRefundDialogVisible.value = true;
}

async function submitCreateRefund(): Promise<void> {
  if (!createRefundForm.orderId) {
    ElMessage.warning('请选择订单');
    return;
  }
  if (!createRefundForm.amountCents || createRefundForm.amountCents < 1) {
    ElMessage.warning('请输入有效的退款金额（分）');
    return;
  }
  creatingRefund.value = true;
  try {
    await adminApi.createRefund({
      orderId: createRefundForm.orderId,
      amountCents: createRefundForm.amountCents,
      reason: createRefundForm.reason.trim() || undefined,
    });
    ElMessage.success('退款已完成');
    createRefundDialogVisible.value = false;
    await refreshAfterRefundChange(createRefundForm.orderId);
  } catch (error) {
    showError(error, '发起退款失败');
  } finally {
    creatingRefund.value = false;
  }
}

async function approveRefund(refund: AdminRefund): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认通过退款单 ${refund.refundNo}，退款 ${formatPrice(refund.amountCents)} 吗？`,
      '退款审核',
      { type: 'warning', confirmButtonText: '通过并退款', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  refundActionId.value = refund.id;
  try {
    await adminApi.approveRefund(refund.id);
    ElMessage.success('退款已完成');
    await refreshAfterRefundChange(refund.orderId);
  } catch (error) {
    showError(error, '审核退款失败');
  } finally {
    refundActionId.value = '';
  }
}

async function rejectRefund(refund: AdminRefund): Promise<void> {
  let reason = '';
  try {
    const result = await ElMessageBox.prompt(
      `确认驳回退款单 ${refund.refundNo} 吗？可填写驳回原因。`,
      '驳回退款',
      {
        confirmButtonText: '确认驳回',
        cancelButtonText: '取消',
        inputPlaceholder: '驳回原因（可选）',
      },
    );
    reason = result.value ?? '';
  } catch {
    return;
  }
  refundActionId.value = refund.id;
  try {
    await adminApi.rejectRefund(refund.id, reason.trim() || undefined);
    ElMessage.success('退款申请已驳回');
    await refreshAfterRefundChange(refund.orderId);
  } catch (error) {
    showError(error, '驳回退款失败');
  } finally {
    refundActionId.value = '';
  }
}

async function printPickingSlip(order: Pick<AdminOrder, 'id'>): Promise<void> {
  printingOrderId.value = order.id;
  try {
    const result = await adminApi.printPickingSlip(order.id);
    pickingSlipResult.value = result;
    pickingSlipVisible.value = true;
    ElMessage.success(
      result.print.isReprint
        ? `拣货单已重打（第 ${result.print.printCount} 次打印，重打 ${result.print.reprintCount} 次）`
        : '拣货单已发送云打印（Mock）',
    );
    await loadOrders();
    if (detailVisible.value && orderDetail.value?.id === order.id) {
      await loadOrderDetail(order.id);
    }
  } catch (error) {
    showError(error, '请稍后重试', '打印拣货单失败');
  } finally {
    printingOrderId.value = '';
  }
}

async function transitionOrder(order: AdminOrder): Promise<void> {
  const action = nextTransition(order.status);
  if (!action) {
    return;
  }
  try {
    await ElMessageBox.confirm(
      action.toStatus === 'DELIVERING'
        ? `确认将订单 ${order.orderNo} 发货吗？将调用同城配送下单并生成运单号。`
        : `确认将订单 ${order.orderNo} 执行「${action.label}」吗？`,
      '订单履约',
      { type: 'warning', confirmButtonText: '确认', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }

  transitioningId.value = order.id;
  try {
    const updated = await adminApi.transitionOrder(order.id, action.toStatus);
    if (action.toStatus === 'DELIVERING' && updated.waybillNo) {
      ElMessage.success(`已发货，运单号 ${updated.waybillNo}`);
    } else {
      ElMessage.success(`已${action.label}`);
    }
    await loadOrders();
    if (detailVisible.value && orderDetail.value?.id === order.id) {
      await loadOrderDetail(order.id);
    }
  } catch (error) {
    if (action.toStatus === 'DELIVERING') {
      showError(error, '请稍后重试', '发货失败');
    } else {
      showError(error, '订单状态更新失败');
    }
  } finally {
    transitioningId.value = '';
  }
}

async function loadDashboard(): Promise<void> {
  await loadStores();
  const tasks: Promise<void>[] = [loadOrders()];
  if (isAdmin.value) {
    tasks.push(loadCategories(), loadCoupons(), loadRefunds(), loadAccounts());
  }
  await Promise.all(tasks);
}

function resetDashboard(): void {
  currentAdmin.value = null;
  stores.value = [];
  selectedStoreId.value = '';
  products.value = [];
  categories.value = [];
  orders.value = [];
  coupons.value = [];
  customers.value = [];
  refunds.value = [];
  accounts.value = [];
  detailVisible.value = false;
  orderDetail.value = null;
  pickingSlipVisible.value = false;
  pickingSlipResult.value = null;
  const unsavedCreateImages = createImages.value;
  createImages.value = [];
  void discardUnsavedImages(unsavedCreateImages);
  const unsavedEditImages = productEditImages.value.filter((image) => !image.id);
  productEditImages.value = [];
  void discardUnsavedImages(unsavedEditImages);
  createDialogVisible.value = false;
  productEditDialogVisible.value = false;
  categoryDialogVisible.value = false;
  editDialogVisible.value = false;
  stockDialogVisible.value = false;
  createCouponDialogVisible.value = false;
  issueDialogVisible.value = false;
  createRefundDialogVisible.value = false;
  refundDetailVisible.value = false;
  refundDetail.value = null;
  changePasswordDialogVisible.value = false;
  createAccountDialogVisible.value = false;
  resetPasswordDialogVisible.value = false;
}

function handleUnauthorized(): void {
  if (!bootstrapping.value && !currentAdmin.value) {
    return;
  }
  clearAdminToken();
  resetDashboard();
  bootstrapping.value = false;
  ElMessage.warning('登录已过期，请重新登录');
}

async function bootstrap(): Promise<void> {
  bootstrapping.value = true;
  if (!getAdminToken()) {
    bootstrapping.value = false;
    return;
  }
  try {
    currentAdmin.value = await adminApi.me();
    bootstrapping.value = false;
    await loadDashboard();
  } catch (error) {
    if (getAdminToken()) {
      clearAdminToken();
      resetDashboard();
      bootstrapping.value = false;
      ElMessage.error(error instanceof Error ? error.message : '恢复登录状态失败');
    } else {
      bootstrapping.value = false;
    }
  }
}

async function handleLoggedIn(result: AdminLoginResult): Promise<void> {
  setAdminToken(result.token);
  currentAdmin.value = result.admin;
  await loadDashboard();
}

async function logout(): Promise<void> {
  try {
    await ElMessageBox.confirm('确认退出当前管理员账号吗？', '退出登录', {
      type: 'warning',
      confirmButtonText: '退出登录',
      cancelButtonText: '取消',
    });
  } catch {
    return;
  }
  clearAdminToken();
  resetDashboard();
  bootstrapping.value = false;
}

const changePasswordDialogVisible = ref(false);
const changingPassword = ref(false);
const changePasswordForm = reactive({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});

function openChangePasswordDialog(): void {
  changePasswordForm.currentPassword = '';
  changePasswordForm.newPassword = '';
  changePasswordForm.confirmPassword = '';
  changePasswordDialogVisible.value = true;
}

async function submitChangePassword(): Promise<void> {
  if (!changePasswordForm.currentPassword) {
    ElMessage.warning('请输入当前密码');
    return;
  }
  if (changePasswordForm.newPassword.length < 8) {
    ElMessage.warning('新密码至少 8 位');
    return;
  }
  if (!changePasswordForm.confirmPassword) {
    ElMessage.warning('请再次输入新密码');
    return;
  }
  if (changePasswordForm.newPassword !== changePasswordForm.confirmPassword) {
    ElMessage.warning('两次输入的新密码不一致');
    return;
  }
  if (changePasswordForm.newPassword === changePasswordForm.currentPassword) {
    ElMessage.warning('新密码不能与当前密码相同');
    return;
  }
  changingPassword.value = true;
  try {
    await adminApi.changePassword(
      changePasswordForm.currentPassword,
      changePasswordForm.newPassword,
    );
    ElMessage.success('密码已修改');
    changePasswordDialogVisible.value = false;
  } catch (error) {
    showError(error, '修改密码失败');
  } finally {
    changingPassword.value = false;
  }
}

const createAccountDialogVisible = ref(false);
const creatingAccount = ref(false);
const createAccountForm = reactive({
  username: '',
  password: '',
  role: 'STAFF' as AdminRole,
});

function openCreateAccountDialog(): void {
  createAccountForm.username = '';
  createAccountForm.password = '';
  createAccountForm.role = 'STAFF';
  createAccountDialogVisible.value = true;
}

async function submitCreateAccount(): Promise<void> {
  if (!createAccountForm.username.trim()) {
    ElMessage.warning('请填写用户名');
    return;
  }
  if (createAccountForm.password.length < 8) {
    ElMessage.warning('初始密码至少 8 位');
    return;
  }
  creatingAccount.value = true;
  try {
    await adminApi.createAccount({
      username: createAccountForm.username.trim(),
      password: createAccountForm.password,
      role: createAccountForm.role,
    });
    ElMessage.success('管理员账号已创建');
    createAccountDialogVisible.value = false;
    await loadAccounts();
  } catch (error) {
    showError(error, '创建管理员账号失败');
  } finally {
    creatingAccount.value = false;
  }
}

async function changeAccountRole(account: AdminAccount, role: AdminRole): Promise<void> {
  if (account.role === role) {
    return;
  }
  const label = role === 'ADMIN' ? '管理员' : '员工';
  try {
    await ElMessageBox.confirm(
      `确认将账号「${account.username}」设为${label}吗？`,
      '修改角色',
      { type: 'warning', confirmButtonText: '确认', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  try {
    await adminApi.updateAccount(account.id, { role });
    ElMessage.success('账号角色已更新');
    await loadAccounts();
  } catch (error) {
    showError(error, '更新账号角色失败');
  }
}

async function toggleAccountActive(account: AdminAccount): Promise<void> {
  const nextActive = !account.isActive;
  if (!nextActive) {
    try {
      await ElMessageBox.confirm(`确认停用账号「${account.username}」吗？`, '停用账号', {
        type: 'warning',
        confirmButtonText: '确认停用',
        cancelButtonText: '取消',
      });
    } catch {
      return;
    }
  }
  try {
    await adminApi.updateAccount(account.id, { isActive: nextActive });
    ElMessage.success(nextActive ? '账号已启用' : '账号已停用');
    await loadAccounts();
  } catch (error) {
    showError(error, '更新账号状态失败');
  }
}

const resetPasswordDialogVisible = ref(false);
const resettingPassword = ref(false);
const resetPasswordForm = reactive({
  accountId: '',
  username: '',
  newPassword: '',
  confirmPassword: '',
});

function openResetPasswordDialog(account: AdminAccount): void {
  resetPasswordForm.accountId = account.id;
  resetPasswordForm.username = account.username;
  resetPasswordForm.newPassword = '';
  resetPasswordForm.confirmPassword = '';
  resetPasswordDialogVisible.value = true;
}

async function submitResetPassword(): Promise<void> {
  if (resetPasswordForm.newPassword.length < 8) {
    ElMessage.warning('新密码至少 8 位');
    return;
  }
  if (resetPasswordForm.newPassword !== resetPasswordForm.confirmPassword) {
    ElMessage.warning('两次输入的新密码不一致');
    return;
  }
  resettingPassword.value = true;
  try {
    await adminApi.resetAccountPassword(
      resetPasswordForm.accountId,
      resetPasswordForm.newPassword,
    );
    ElMessage.success('密码已重置');
    resetPasswordDialogVisible.value = false;
  } catch (error) {
    showError(error, '重置密码失败');
  } finally {
    resettingPassword.value = false;
  }
}

onMounted(() => {
  window.addEventListener(ADMIN_UNAUTHORIZED_EVENT, handleUnauthorized);
  void bootstrap();
});

onBeforeUnmount(() => {
  window.removeEventListener(ADMIN_UNAUTHORIZED_EVENT, handleUnauthorized);
});
</script>

<template>
  <div v-if="bootstrapping" class="auth-loading">正在校验登录状态...</div>
  <AdminLogin v-else-if="!currentAdmin" @logged-in="handleLoggedIn" />
  <el-container v-else class="admin-layout">
    <el-header class="admin-header">
      <span class="admin-title">本地超市管理后台</span>
      <div class="admin-actions">
        <el-select
          v-model="selectedStoreId"
          class="store-select"
          placeholder="选择门店"
          @change="loadProducts"
        >
          <el-option
            v-for="store in stores"
            :key="store.id"
            :label="`${store.name}${store.effectiveOpen ? '' : '（休息中）'}`"
            :value="store.id"
          />
        </el-select>
        <el-tag v-if="selectedStore" :type="selectedStore.effectiveOpen ? 'success' : 'info'">
          {{ selectedStore.effectiveOpen ? '营业中' : '休息中' }}
        </el-tag>
        <span v-if="selectedStore" class="muted store-hours">
          {{ formatStoreHours(selectedStore) }}
        </span>
        <el-button v-if="isAdmin && selectedStore" link type="primary" @click="openStoreConfigDialog">
          门店配置
        </el-button>
        <div class="admin-user">
          <span class="admin-user__name">{{ currentAdmin?.username }}</span>
          <el-tag size="small" :type="currentAdmin?.role === 'ADMIN' ? 'danger' : 'info'">
            {{ currentAdmin?.role === 'ADMIN' ? '管理员' : '员工' }}
          </el-tag>
          <el-button link type="primary" @click="openChangePasswordDialog">修改密码</el-button>
          <el-button link type="primary" @click="logout">退出登录</el-button>
        </div>
      </div>
    </el-header>

    <el-main>
      <el-card shadow="never">
        <el-tabs v-model="activeTab">
          <el-tab-pane label="商品与库存" name="products">
            <div class="toolbar">
              <el-button v-if="isAdmin" type="primary" @click="openCreateDialog">新增商品</el-button>
              <el-button :loading="loadingProducts" @click="loadProducts">刷新</el-button>
            </div>
            <el-table
              v-loading="loadingProducts"
              :data="skuRows"
              row-key="sku.id"
              empty-text="暂无商品，请点击“新增商品”"
            >
              <el-table-column label="商品">
                <template #default="{ row }">
                  <div class="product-cell">
                    <el-image
                      v-if="row.images?.length"
                      class="product-thumb"
                      :src="resolveAssetUrl(row.images[0].url)"
                      :preview-src-list="row.images.map((image: AdminProductImage) => resolveAssetUrl(image.url))"
                      preview-teleported
                      fit="cover"
                    />
                    <div v-else class="product-thumb product-thumb--empty">无图</div>
                    <div>
                      <div class="product-name">{{ row.productName }}</div>
                      <div v-if="row.description" class="muted">{{ row.description }}</div>
                      <div v-if="row.images?.length > 1" class="muted">
                        共 {{ row.images.length }} 张图片
                      </div>
                    </div>
                  </div>
                </template>
              </el-table-column>
              <el-table-column prop="categoryName" label="分类" width="120" />
              <el-table-column prop="sku.name" label="规格" min-width="120" />
              <el-table-column label="价格" width="130">
                <template #default="{ row }">
                  {{ formatPrice(row.sku.priceCents) }}
                  <span v-if="row.sku.pricingMode === 'WEIGHT'" class="muted">/500g</span>
                </template>
              </el-table-column>
              <el-table-column label="计价方式" width="130">
                <template #default="{ row }">
                  <el-tag :type="row.sku.pricingMode === 'WEIGHT' ? 'warning' : 'info'">
                    {{ row.sku.pricingMode === 'WEIGHT' ? '称重' : '计件' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="状态" width="100">
                <template #default="{ row }">
                  <el-tag :type="row.sku.status === 'ON_SALE' ? 'success' : 'info'">
                    {{ row.sku.status === 'ON_SALE' ? '在售' : '下架' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="sku.stock" label="可售库存" width="110" />
              <el-table-column prop="sku.reserved" label="已预占" width="100" />
              <el-table-column v-if="isAdmin" label="操作" width="250">
                <template #default="{ row }">
                  <el-button
                    v-if="row.isFirstSku"
                    link
                    type="primary"
                    @click="openProductEditDialog(row)"
                  >
                    编辑商品
                  </el-button>
                  <el-button link type="primary" @click="openEditDialog(row)">编辑</el-button>
                  <el-button link type="primary" @click="openStockDialog(row)">改库存</el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>

          <el-tab-pane v-if="isAdmin" label="商品分类" name="categories">
            <div class="toolbar">
              <el-button type="primary" @click="openCreateCategoryDialog">新增分类</el-button>
              <el-button :loading="loadingCategories" @click="loadCategories">刷新</el-button>
            </div>
            <el-table
              v-loading="loadingCategories"
              :data="categories"
              row-key="id"
              empty-text="暂无分类，请点击“新增分类”"
            >
              <el-table-column prop="name" label="分类名称" min-width="180" />
              <el-table-column prop="sortOrder" label="排序" width="100" />
              <el-table-column label="启用状态" width="110">
                <template #default="{ row }">
                  <el-tag :type="row.enabled ? 'success' : 'info'">
                    {{ row.enabled ? '启用' : '停用' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="productCount" label="商品数" width="100" />
              <el-table-column label="创建时间" width="190">
                <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="160">
                <template #default="{ row }">
                  <el-button link type="primary" @click="openEditCategoryDialog(row)">
                    编辑
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    :loading="deletingCategoryId === row.id"
                    @click="deleteCategory(row)"
                  >
                    删除
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>

          <el-tab-pane label="订单" name="orders">
            <div class="toolbar">
              <el-button :loading="loadingOrders" @click="loadOrders">刷新订单</el-button>
            </div>
            <el-table
              v-loading="loadingOrders"
              :data="orders"
              row-key="id"
              empty-text="暂无订单"
            >
              <el-table-column prop="orderNo" label="订单号" width="200" />
              <el-table-column label="状态" width="100">
                <template #default="{ row }">
                  <el-tag :type="statusTagType(row.status)">{{ statusLabel(row.status) }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="商品" min-width="240">
                <template #default="{ row }">
                  <div v-for="(item, index) in row.items" :key="item.id ?? index">
                    {{ item.productName }}（{{ item.skuName }}）× {{ item.quantity }}
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="实付金额" width="150">
                <template #default="{ row }">
                  <div>{{ formatPrice(orderPayableCents(row)) }}</div>
                  <div v-if="row.discountCents > 0" class="muted">
                    商品 {{ formatPrice(row.totalCents) }} / 优惠 -{{ formatPrice(row.discountCents) }}
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="收货人" width="180">
                <template #default="{ row }">
                  {{ row.receiverName }} / {{ row.receiverPhone }}
                </template>
              </el-table-column>
              <el-table-column label="下单时间" width="190">
                <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="支付截止时间" width="220">
                <template #default="{ row }">
                  <span :class="{ 'text-danger': isPayExpired(row) }">
                    {{ payDeadlineText(row) }}
                  </span>
                </template>
              </el-table-column>
              <el-table-column label="支付时间" width="190">
                <template #default="{ row }">{{ formatDateTime(row.paidAt) }}</template>
              </el-table-column>
              <el-table-column label="配送信息" width="220">
                <template #default="{ row }">
                  <template v-if="row.waybillNo">
                    <div>{{ row.waybillNo }}</div>
                    <div class="muted">{{ row.courierName }} / {{ row.courierPhone }}</div>
                  </template>
                  <span v-else class="muted">-</span>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="300" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" @click="openOrderDetail(row)">详情</el-button>
                  <el-button
                    v-if="row.status === 'PICKING'"
                    link
                    type="primary"
                    :loading="printingOrderId === row.id"
                    @click="printPickingSlip(row)"
                  >
                    {{ row.pickingSlipPrintedAt ? '重打拣货单' : '打印拣货单' }}
                  </el-button>
                  <el-button
                    v-if="nextTransition(row.status)"
                    link
                    type="primary"
                    :loading="transitioningId === row.id"
                    @click="transitionOrder(row)"
                  >
                    {{ nextTransition(row.status)?.label }}
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>

          <el-tab-pane v-if="isAdmin" label="优惠券" name="coupons">
            <div class="toolbar">
              <el-button type="primary" @click="openCreateCouponDialog">新建优惠券</el-button>
              <el-button :loading="loadingCoupons" @click="loadCoupons">刷新</el-button>
            </div>
            <el-table
              v-loading="loadingCoupons"
              :data="coupons"
              row-key="id"
              empty-text="暂无优惠券，请点击“新建优惠券”"
            >
              <el-table-column prop="title" label="标题" min-width="150" />
              <el-table-column label="满减规则" width="180">
                <template #default="{ row }">
                  满 {{ formatPrice(row.thresholdCents) }} 减 {{ formatPrice(row.discountCents) }}
                </template>
              </el-table-column>
              <el-table-column label="有效期" min-width="290">
                <template #default="{ row }">
                  {{ formatDateTime(row.validFrom) }} ~ {{ formatDateTime(row.validUntil) }}
                </template>
              </el-table-column>
              <el-table-column label="领取 / 核销" width="160">
                <template #default="{ row }">
                  已领 {{ row.claimedCount }} / {{ row.totalQuantity }}，已用 {{ row.usedCount }}
                </template>
              </el-table-column>
              <el-table-column label="状态" width="90">
                <template #default="{ row }">
                  <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'info'">
                    {{ row.status === 'ACTIVE' ? '启用' : '停用' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="170">
                <template #default="{ row }">
                  <el-button
                    link
                    type="primary"
                    :disabled="row.status !== 'ACTIVE'"
                    @click="openIssueDialog(row)"
                  >
                    发放
                  </el-button>
                  <el-button
                    link
                    type="primary"
                    :loading="updatingCouponId === row.id"
                    @click="toggleCouponStatus(row)"
                  >
                    {{ row.status === 'ACTIVE' ? '停用' : '启用' }}
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>

          <el-tab-pane v-if="isAdmin" label="售后退款" name="refunds">
            <div class="toolbar">
              <el-button type="primary" @click="openCreateRefundDialog">发起退款</el-button>
              <el-button :loading="loadingRefunds" @click="loadRefunds">刷新退款单</el-button>
            </div>
            <el-alert
              v-if="overduePendingRefunds.length > 0"
              class="refund-overdue-alert"
              type="warning"
              :closable="false"
              show-icon
              style="margin-bottom: 12px"
              :title="`有 ${overduePendingRefunds.length} 笔待处理退款超过 ${REFUND_PENDING_OVERDUE_HOURS} 小时未处理，请尽快审核，否则对应订单将持续停留在配送中。`"
            />
            <el-table
              v-loading="loadingRefunds"
              :data="refunds"
              row-key="id"
              empty-text="暂无退款单"
            >
              <el-table-column prop="refundNo" label="退款单号" width="210" />
              <el-table-column label="订单号" width="200">
                <template #default="{ row }">{{ row.order.orderNo }}</template>
              </el-table-column>
              <el-table-column label="类型" width="130">
                <template #default="{ row }">{{ refundTypeLabel(row.type) }}</template>
              </el-table-column>
              <el-table-column label="退款金额" width="110">
                <template #default="{ row }">{{ formatPrice(row.amountCents) }}</template>
              </el-table-column>
              <el-table-column label="原因" min-width="180">
                <template #default="{ row }">{{ row.reason || '-' }}</template>
              </el-table-column>
              <el-table-column label="凭证" width="150">
                <template #default="{ row }">
                  <div v-if="row.evidenceImages?.length" class="evidence-list">
                    <el-image
                      v-for="image in row.evidenceImages"
                      :key="image.id"
                      class="evidence-thumb"
                      :src="resolveAssetUrl(image.url)"
                      :preview-src-list="
                        row.evidenceImages.map((item: RefundEvidenceImage) =>
                          resolveAssetUrl(item.url),
                        )
                      "
                      preview-teleported
                      fit="cover"
                    />
                  </div>
                  <span v-else class="muted">-</span>
                </template>
              </el-table-column>
              <el-table-column label="状态" width="110">
                <template #default="{ row }">
                  <el-tag :type="refundStatusTagType(row.status)">
                    {{ refundStatusLabel(row.status) }}
                  </el-tag>
                  <el-tag
                    v-if="isRefundOverdue(row)"
                    class="refund-overdue-tag"
                    type="danger"
                    style="margin-left: 6px"
                  >
                    超时未处理
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="申请时间" width="190">
                <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="处理时间" width="190">
                <template #default="{ row }">{{ formatDateTime(row.processedAt) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="240" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" @click="openRefundDetail(row)">详情</el-button>
                  <template v-if="row.status === 'PENDING'">
                    <el-button
                      link
                      type="primary"
                      :loading="refundActionId === row.id"
                      @click="approveRefund(row)"
                    >
                      通过并退款
                    </el-button>
                    <el-button
                      link
                      type="danger"
                      :loading="refundActionId === row.id"
                      @click="rejectRefund(row)"
                    >
                      驳回
                    </el-button>
                  </template>
                  <el-button
                    v-else
                    link
                    type="primary"
                    @click="openOrderDetail({ id: row.orderId } as AdminOrder)"
                  >
                    查看订单
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>

          <el-tab-pane v-if="isAdmin" label="账号管理" name="accounts">
            <div class="toolbar">
              <el-button type="primary" @click="openCreateAccountDialog">新建账号</el-button>
              <el-button :loading="loadingAccounts" @click="loadAccounts">刷新</el-button>
            </div>
            <el-table
              v-loading="loadingAccounts"
              :data="accounts"
              row-key="id"
              empty-text="暂无管理员账号"
            >
              <el-table-column prop="username" label="用户名" min-width="160" />
              <el-table-column label="角色" width="120">
                <template #default="{ row }">
                  <el-tag :type="row.role === 'ADMIN' ? 'danger' : 'info'">
                    {{ row.role === 'ADMIN' ? '管理员' : '员工' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="状态" width="100">
                <template #default="{ row }">
                  <el-tag :type="row.isActive ? 'success' : 'info'">
                    {{ row.isActive ? '启用' : '已停用' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="创建时间" width="190">
                <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="330" fixed="right">
                <template #default="{ row }">
                  <el-button
                    v-if="row.role === 'STAFF'"
                    link
                    type="primary"
                    :disabled="row.id === currentAdmin?.id"
                    @click="changeAccountRole(row, 'ADMIN')"
                  >
                    设为管理员
                  </el-button>
                  <el-button
                    v-else
                    link
                    type="warning"
                    :disabled="row.id === currentAdmin?.id"
                    @click="changeAccountRole(row, 'STAFF')"
                  >
                    设为员工
                  </el-button>
                  <el-button link type="primary" @click="openResetPasswordDialog(row)">
                    重置密码
                  </el-button>
                  <el-button
                    link
                    :type="row.isActive ? 'danger' : 'primary'"
                    :disabled="row.id === currentAdmin?.id && row.isActive"
                    @click="toggleAccountActive(row)"
                  >
                    {{ row.isActive ? '停用' : '启用' }}
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>
        </el-tabs>
      </el-card>
    </el-main>

    <el-dialog
      v-model="createDialogVisible"
      title="新增商品"
      width="600px"
      @closed="handleCreateDialogClosed"
    >
      <el-form label-width="100px">
        <el-form-item label="商品名称" required>
          <el-input v-model="createForm.name" maxlength="100" placeholder="例如：农夫山泉 550ml" />
        </el-form-item>
        <el-form-item label="商品描述">
          <el-input v-model="createForm.description" maxlength="500" placeholder="可选" />
        </el-form-item>
        <el-form-item label="商品分类">
          <el-select
            v-model="createForm.categoryId"
            clearable
            placeholder="未分类"
            style="width: 100%"
          >
            <el-option
              v-for="category in categories"
              :key="category.id"
              :label="`${category.name}${category.enabled ? '' : '（已停用）'}`"
              :value="category.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="商品图片">
          <ProductImageManager v-model="createImages" @remove="handleImageRemoved" />
        </el-form-item>
        <el-form-item label="规格名称" required>
          <el-input v-model="createForm.skuName" maxlength="100" placeholder="例如：550ml/瓶" />
        </el-form-item>
        <el-form-item label="计价方式" required>
          <el-select v-model="createForm.pricingMode" style="width: 100%">
            <el-option label="计件（按数量）" value="PIECE" />
            <el-option label="称重（按 500g 单价）" value="WEIGHT" />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="createForm.pricingMode === 'WEIGHT' ? '价格（分/500g）' : '价格（分）'"
          required
        >
          <el-input-number v-model="createForm.priceCents" :min="0" :step="100" />
        </el-form-item>
        <el-form-item label="初始库存" required>
          <el-input-number v-model="createForm.stock" :min="0" :step="1" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="creating" @click="submitCreate">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="productEditDialogVisible"
      title="编辑商品"
      width="600px"
      @closed="handleProductEditDialogClosed"
    >
      <el-form label-width="100px">
        <el-form-item label="商品名称" required>
          <el-input v-model="productEditForm.name" maxlength="100" />
        </el-form-item>
        <el-form-item label="商品描述">
          <el-input v-model="productEditForm.description" maxlength="500" placeholder="可选" />
        </el-form-item>
        <el-form-item label="商品分类">
          <el-select
            v-model="productEditForm.categoryId"
            clearable
            placeholder="未分类"
            style="width: 100%"
          >
            <el-option
              v-for="category in categories"
              :key="category.id"
              :label="`${category.name}${category.enabled ? '' : '（已停用）'}`"
              :value="category.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="商品图片">
          <ProductImageManager v-model="productEditImages" @remove="handleImageRemoved" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="productEditDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingProduct" @click="submitProductEdit">
          保存
        </el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="categoryDialogVisible"
      :title="categoryForm.categoryId ? '编辑分类' : '新增分类'"
      width="440px"
    >
      <el-form label-width="90px">
        <el-form-item label="分类名称" required>
          <el-input v-model="categoryForm.name" maxlength="50" placeholder="例如：新鲜水果" />
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="categoryForm.sortOrder" :min="0" :step="10" />
          <span class="muted" style="margin-left: 10px">数字越小越靠前</span>
        </el-form-item>
        <el-form-item label="启用状态">
          <el-switch
            v-model="categoryForm.enabled"
            active-text="启用"
            inactive-text="停用"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="categoryDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingCategory" @click="submitCategory">
          保存
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="editDialogVisible" title="编辑 SKU" width="440px">
      <el-form label-width="100px">
        <el-form-item label="商品">
          <span>{{ editForm.productName }}</span>
        </el-form-item>
        <el-form-item label="规格名称" required>
          <el-input v-model="editForm.name" maxlength="100" />
        </el-form-item>
        <el-form-item label="计价方式" required>
          <el-select v-model="editForm.pricingMode" style="width: 100%">
            <el-option label="计件（按数量）" value="PIECE" />
            <el-option label="称重（按 500g 单价）" value="WEIGHT" />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="editForm.pricingMode === 'WEIGHT' ? '价格（分/500g）' : '价格（分）'"
          required
        >
          <el-input-number v-model="editForm.priceCents" :min="0" :step="100" />
        </el-form-item>
        <el-form-item label="销售状态">
          <el-select v-model="editForm.status">
            <el-option label="在售" value="ON_SALE" />
            <el-option label="下架" value="OFF_SALE" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingEdit" @click="submitEdit">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="stockDialogVisible" title="调整可售库存" width="420px">
      <el-form label-width="100px">
        <el-form-item label="商品">
          <span>{{ stockForm.productName }}（{{ stockForm.skuName }}）</span>
        </el-form-item>
        <el-form-item label="已预占">
          <span>{{ stockForm.reserved }}</span>
        </el-form-item>
        <el-form-item label="可售库存" required>
          <el-input-number v-model="stockForm.stock" :min="0" :step="1" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="stockDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingStock" @click="submitStock">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="createCouponDialogVisible" title="新建满减优惠券" width="480px">
      <el-form label-width="110px">
        <el-form-item label="标题" required>
          <el-input v-model="createCouponForm.title" maxlength="100" placeholder="例如：满 30 减 10" />
        </el-form-item>
        <el-form-item label="门槛（分）" required>
          <el-input-number v-model="createCouponForm.thresholdCents" :min="1" :step="100" />
        </el-form-item>
        <el-form-item label="优惠（分）" required>
          <el-input-number v-model="createCouponForm.discountCents" :min="1" :step="100" />
        </el-form-item>
        <el-form-item label="发放数量" required>
          <el-input-number v-model="createCouponForm.totalQuantity" :min="1" :step="1" />
        </el-form-item>
        <el-form-item label="生效时间" required>
          <el-date-picker
            v-model="createCouponForm.validFrom"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            placeholder="选择开始时间"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="失效时间" required>
          <el-date-picker
            v-model="createCouponForm.validUntil"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            placeholder="选择结束时间"
            style="width: 100%"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createCouponDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="creatingCoupon" @click="submitCreateCoupon">
          保存
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="issueDialogVisible" title="发放优惠券" width="440px">
      <el-form label-width="90px">
        <el-form-item label="优惠券">
          <span>{{ issueForm.couponTitle }}</span>
        </el-form-item>
        <el-form-item label="顾客" required>
          <el-select
            v-model="issueForm.customerId"
            placeholder="选择顾客"
            filterable
            style="width: 100%"
          >
            <el-option
              v-for="customer in customers"
              :key="customer.id"
              :label="customer.nickname ? `${customer.nickname}（${customer.id}）` : customer.id"
              :value="customer.id"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="issueDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="issuingCoupon" @click="submitIssueCoupon">
          发放
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="createRefundDialogVisible" title="发起退款" width="480px">
      <el-form label-width="110px">
        <el-form-item label="订单" required>
          <el-select
            v-model="createRefundForm.orderId"
            placeholder="选择可退款订单"
            filterable
            style="width: 100%"
          >
            <el-option
              v-for="order in orders.filter((item) =>
                ['PAID', 'PICKING', 'DELIVERING', 'COMPLETED'].includes(item.status),
              )"
              :key="order.id"
              :label="`${order.orderNo}（${statusLabel(order.status)}，实付 ${formatPrice(
                orderPayableCents(order),
              )}）`"
              :value="order.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="退款金额（分）" required>
          <el-input-number
            v-model="createRefundForm.amountCents"
            :min="1"
            :step="100"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="退款原因">
          <el-input
            v-model="createRefundForm.reason"
            type="textarea"
            maxlength="500"
            placeholder="例如：商品质量问题、客服补偿"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createRefundDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="creatingRefund" @click="submitCreateRefund">
          确认退款
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="refundDetailVisible" title="退款详情" width="620px">
      <div v-loading="loadingRefundDetail">
        <template v-if="refundDetail">
          <el-descriptions :column="2" border>
            <el-descriptions-item label="退款单号">{{ refundDetail.refundNo }}</el-descriptions-item>
            <el-descriptions-item label="订单号">{{ refundDetail.order.orderNo }}</el-descriptions-item>
            <el-descriptions-item label="类型">
              {{ refundTypeLabel(refundDetail.type) }}
            </el-descriptions-item>
            <el-descriptions-item label="状态">
              <el-tag :type="refundStatusTagType(refundDetail.status)">
                {{ refundStatusLabel(refundDetail.status) }}
              </el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="退款金额">
              {{ formatPrice(refundDetail.amountCents) }}
            </el-descriptions-item>
            <el-descriptions-item label="订单状态">
              {{ statusLabel(refundDetail.order.status) }}
            </el-descriptions-item>
            <el-descriptions-item label="申请时间">
              {{ formatDateTime(refundDetail.createdAt) }}
            </el-descriptions-item>
            <el-descriptions-item label="处理时间">
              {{ formatDateTime(refundDetail.processedAt) }}
            </el-descriptions-item>
            <el-descriptions-item label="原因" :span="2">
              {{ refundDetail.reason || '-' }}
            </el-descriptions-item>
          </el-descriptions>
          <h4 class="section-title">售后凭证</h4>
          <div v-if="refundDetail.evidenceImages?.length" class="evidence-list evidence-list--large">
            <el-image
              v-for="image in refundDetail.evidenceImages"
              :key="image.id"
              class="evidence-thumb evidence-thumb--large"
              :src="resolveAssetUrl(image.url)"
              :preview-src-list="
                refundDetail.evidenceImages.map((item: RefundEvidenceImage) =>
                  resolveAssetUrl(item.url),
                )
              "
              preview-teleported
              fit="cover"
            />
          </div>
          <div v-else class="muted">未上传凭证图片</div>
        </template>
      </div>
      <template #footer>
        <el-button @click="refundDetailVisible = false">关闭</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="changePasswordDialogVisible" title="修改密码" width="440px">
      <el-form label-width="110px">
        <el-form-item label="当前密码" required>
          <el-input
            v-model="changePasswordForm.currentPassword"
            type="password"
            show-password
            maxlength="200"
            autocomplete="current-password"
          />
        </el-form-item>
        <el-form-item label="新密码" required>
          <el-input
            v-model="changePasswordForm.newPassword"
            type="password"
            show-password
            maxlength="200"
            autocomplete="new-password"
            placeholder="至少 8 位"
          />
        </el-form-item>
        <el-form-item label="确认新密码" required>
          <el-input
            v-model="changePasswordForm.confirmPassword"
            type="password"
            show-password
            maxlength="200"
            autocomplete="new-password"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="changePasswordDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="changingPassword" @click="submitChangePassword">
          保存
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="createAccountDialogVisible" title="新建管理员账号" width="460px">
      <el-form label-width="100px">
        <el-form-item label="用户名" required>
          <el-input
            v-model="createAccountForm.username"
            maxlength="50"
            autocomplete="off"
            placeholder="请输入登录用户名"
          />
        </el-form-item>
        <el-form-item label="初始密码" required>
          <el-input
            v-model="createAccountForm.password"
            type="password"
            show-password
            maxlength="200"
            autocomplete="new-password"
            placeholder="至少 8 位"
          />
        </el-form-item>
        <el-form-item label="角色" required>
          <el-select v-model="createAccountForm.role" style="width: 100%">
            <el-option label="员工（仅订单履约与查看）" value="STAFF" />
            <el-option label="管理员（全部权限）" value="ADMIN" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createAccountDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="creatingAccount" @click="submitCreateAccount">
          创建
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="resetPasswordDialogVisible" title="重置密码" width="440px">
      <el-form label-width="110px">
        <el-form-item label="账号">
          <span>{{ resetPasswordForm.username }}</span>
        </el-form-item>
        <el-form-item label="新密码" required>
          <el-input
            v-model="resetPasswordForm.newPassword"
            type="password"
            show-password
            maxlength="200"
            autocomplete="new-password"
            placeholder="至少 8 位"
          />
        </el-form-item>
        <el-form-item label="确认新密码" required>
          <el-input
            v-model="resetPasswordForm.confirmPassword"
            type="password"
            show-password
            maxlength="200"
            autocomplete="new-password"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="resetPasswordDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="resettingPassword" @click="submitResetPassword">
          保存
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="storeConfigDialogVisible" title="门店配置" width="480px">
      <el-form label-width="120px">
        <el-form-item label="门店">
          <span>{{ selectedStore?.name }}</span>
        </el-form-item>
        <el-form-item label="营业状态">
          <el-switch
            v-model="storeConfigForm.isOpen"
            active-text="营业中"
            inactive-text="临时休息"
          />
        </el-form-item>
        <el-form-item label="营业开始时间">
          <el-input
            v-model="storeConfigForm.openTime"
            maxlength="5"
            clearable
            placeholder="HH:mm，例如 08:00"
          />
        </el-form-item>
        <el-form-item label="营业结束时间">
          <el-input
            v-model="storeConfigForm.closeTime"
            maxlength="5"
            clearable
            placeholder="HH:mm，例如 22:00"
          />
        </el-form-item>
        <el-form-item>
          <span class="muted">
            两项都留空表示全天营业；支持跨午夜时段（如 22:00–02:00），当前按 Asia/Shanghai 时区计算。
          </span>
        </el-form-item>
        <el-form-item label="配送半径（km）" required>
          <el-input-number
            v-model="storeConfigForm.deliveryRadiusKm"
            :min="0.1"
            :max="100"
            :step="0.5"
            :precision="1"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="storeConfigDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingStore" @click="submitStoreConfig">
          保存
        </el-button>
      </template>
    </el-dialog>

    <el-drawer v-model="detailVisible" title="订单详情" size="760px">
      <div v-loading="loadingDetail">
        <template v-if="orderDetail">
          <el-descriptions :column="2" border>
            <el-descriptions-item label="订单号">{{ orderDetail.orderNo }}</el-descriptions-item>
            <el-descriptions-item label="状态">
              <el-tag :type="statusTagType(orderDetail.status)">
                {{ statusLabel(orderDetail.status) }}
              </el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="商品金额">
              {{ formatPrice(orderDetail.totalCents) }}
            </el-descriptions-item>
            <el-descriptions-item label="优惠金额">
              {{ orderDetail.discountCents > 0 ? `-${formatPrice(orderDetail.discountCents)}` : '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="实付金额">
              {{ formatPrice(orderPayableCents(orderDetail)) }}
            </el-descriptions-item>
            <el-descriptions-item label="下单时间">
              {{ formatDateTime(orderDetail.createdAt) }}
            </el-descriptions-item>
            <el-descriptions-item v-if="orderDetail.couponTitle" label="优惠券" :span="2">
              {{ orderDetail.couponTitle }}（满
              {{ formatPrice(orderDetail.couponThresholdCents ?? 0) }} 减
              {{ formatPrice(orderDetail.couponDiscountCents ?? 0) }}）
            </el-descriptions-item>
            <el-descriptions-item label="收货人">
              {{ orderDetail.receiverName }} / {{ orderDetail.receiverPhone }}
            </el-descriptions-item>
            <el-descriptions-item label="支付截止时间">
              <span :class="{ 'text-danger': isPayExpired(orderDetail) }">
                {{ formatDateTime(orderDetail.payExpireAt) }}
              </span>
              <el-tag
                v-if="orderDetail.status === 'PENDING_PAYMENT'"
                size="small"
                :type="isPayExpired(orderDetail) ? 'danger' : 'warning'"
                style="margin-left: 8px"
              >
                {{ isPayExpired(orderDetail) ? '已超时' : '待支付' }}
              </el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="支付时间">
              {{ formatDateTime(orderDetail.paidAt) }}
            </el-descriptions-item>
            <el-descriptions-item label="收货地址" :span="2">
              {{ orderDetail.addressDetail }}
              <span class="muted">
                （{{ orderDetail.latitude }}, {{ orderDetail.longitude }}）
              </span>
            </el-descriptions-item>
            <el-descriptions-item v-if="orderDetail.remark" label="备注" :span="2">
              {{ orderDetail.remark }}
            </el-descriptions-item>
            <el-descriptions-item label="拣货单" :span="2">
              <template v-if="orderDetail.pickingSlipPrintedAt">
                已打印 {{ formatDateTime(orderDetail.pickingSlipPrintedAt) }}，已重打
                {{ orderDetail.pickingSlipReprintCount ?? 0 }} 次
              </template>
              <span v-else class="muted">未打印</span>
            </el-descriptions-item>
            <el-descriptions-item v-if="orderDetail.waybillNo" label="配送信息" :span="2">
              <div>运单号：{{ orderDetail.waybillNo }}</div>
              <div>
                骑手：{{ orderDetail.courierName }} / {{ orderDetail.courierPhone }}，发货时间：
                {{ formatDateTime(orderDetail.deliveryRequestedAt) }}
              </div>
              <div class="muted">{{ deliveryProviderLabel(orderDetail.deliveryProvider) }}</div>
            </el-descriptions-item>
          </el-descriptions>

          <div class="detail-actions">
            <el-button
              v-if="nextTransition(orderDetail.status)"
              type="primary"
              :loading="transitioningId === orderDetail.id"
              @click="transitionOrder(orderDetail)"
            >
              {{ nextTransition(orderDetail.status)?.label }}
            </el-button>
            <el-button
              v-if="orderDetail.status === 'PICKING'"
              :loading="printingOrderId === orderDetail.id"
              @click="printPickingSlip(orderDetail)"
            >
              {{ orderDetail.pickingSlipPrintedAt ? '重打拣货单' : '打印拣货单' }}
            </el-button>
            <el-button :loading="loadingDetail" @click="loadOrderDetail(orderDetail.id)">
              刷新
            </el-button>
          </div>

          <h4 class="section-title">商品明细</h4>
          <el-table :data="orderDetail.items" size="small">
            <el-table-column prop="productName" label="商品" min-width="130" />
            <el-table-column prop="skuName" label="规格" min-width="90" />
            <el-table-column label="单价" width="100">
              <template #default="{ row }">
                {{ formatPrice(row.unitPriceCents) }}
                <span v-if="row.pricingMode === 'WEIGHT'" class="muted">/500g</span>
              </template>
            </el-table-column>
            <el-table-column label="计价" width="78">
              <template #default="{ row }">{{ row.pricingMode === 'WEIGHT' ? '称重' : '计件' }}</template>
            </el-table-column>
            <el-table-column prop="quantity" label="数量" width="60" />
            <el-table-column label="重量 / 实称" width="230">
              <template #default="{ row }">
                <template v-if="row.pricingMode === 'WEIGHT'">
                  <div class="muted">预估 {{ row.estimatedWeightGrams }}g</div>
                  <template v-if="row.actualWeightGrams != null">
                    <div>实称 {{ row.actualWeightGrams }}g</div>
                  </template>
                  <template v-else-if="orderDetail.status === 'PICKING'">
                    <div class="weight-editor">
                      <el-input-number
                        v-model="weightInputs[row.id]"
                        :min="1"
                        :max="100000"
                        :step="10"
                        size="small"
                        controls-position="right"
                      />
                      <el-button
                        link
                        type="primary"
                        :loading="weighingItemId === row.id"
                        @click="submitActualWeight(row)"
                      >
                        结算
                      </el-button>
                    </div>
                  </template>
                  <div v-else class="muted">尚未录入实称</div>
                </template>
                <span v-else class="muted">-</span>
              </template>
            </el-table-column>
            <el-table-column label="小计" width="110">
              <template #default="{ row }">
                <template v-if="row.actualSubtotalCents != null">
                  <div>{{ formatPrice(row.actualSubtotalCents) }}</div>
                  <div class="muted">预估 {{ formatPrice(row.subtotalCents) }}</div>
                </template>
                <template v-else>{{ formatPrice(row.subtotalCents) }}</template>
              </template>
            </el-table-column>
          </el-table>

          <template v-if="orderDetail.supplements.length > 0">
            <h4 class="section-title">称重补差</h4>
            <el-table :data="orderDetail.supplements" size="small">
              <el-table-column prop="chargeNo" label="补差单号" min-width="180" />
              <el-table-column label="补差金额" width="100">
                <template #default="{ row }">{{ formatPrice(row.amountCents) }}</template>
              </el-table-column>
              <el-table-column label="状态" width="100">
                <template #default="{ row }">
                  <el-tag :type="row.status === 'PAID' ? 'success' : 'warning'">
                    {{ row.status === 'PAID' ? '已收款' : '待收款' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="providerTransactionId" label="收款交易号" min-width="180" />
              <el-table-column label="操作" width="140">
                <template #default="{ row }">
                  <el-button
                    v-if="row.status === 'PENDING_PAYMENT'"
                    link
                    type="primary"
                    :loading="collectingChargeId === row.id"
                    @click="collectSupplement(row)"
                  >
                    收取补差（Mock）
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </template>

          <h4 class="section-title">退款记录</h4>
          <el-table :data="orderDetail.refundOrders" size="small" empty-text="暂无退款记录">
            <el-table-column prop="refundNo" label="退款单号" min-width="180" />
            <el-table-column label="类型" width="100">
              <template #default="{ row }">{{ refundTypeLabel(row.type) }}</template>
            </el-table-column>
            <el-table-column label="金额" width="90">
              <template #default="{ row }">{{ formatPrice(row.amountCents) }}</template>
            </el-table-column>
            <el-table-column label="状态" width="95">
              <template #default="{ row }">
                <el-tag size="small" :type="refundStatusTagType(row.status)">
                  {{ refundStatusLabel(row.status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="reason" label="原因" min-width="150" />
            <el-table-column label="凭证" width="150">
              <template #default="{ row }">
                <div v-if="row.evidenceImages?.length" class="evidence-list">
                  <el-image
                    v-for="image in row.evidenceImages"
                    :key="image.id"
                    class="evidence-thumb"
                    :src="resolveAssetUrl(image.url)"
                    :preview-src-list="
                      row.evidenceImages.map((item: RefundEvidenceImage) =>
                        resolveAssetUrl(item.url),
                      )
                    "
                    preview-teleported
                    fit="cover"
                  />
                </div>
                <span v-else class="muted">-</span>
              </template>
            </el-table-column>
            <el-table-column label="时间" width="170">
              <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
            </el-table-column>
          </el-table>

          <h4 class="section-title">状态日志</h4>
          <el-timeline>
            <el-timeline-item
              v-for="log in orderDetail.statusLogs"
              :key="log.id"
              :timestamp="formatDateTime(log.createdAt)"
            >
              {{ log.fromStatus ? `${statusLabel(log.fromStatus)} → ` : '' }}{{ statusLabel(log.toStatus) }}
              <span v-if="log.remark" class="muted">（{{ log.remark }}）</span>
            </el-timeline-item>
          </el-timeline>

          <h4 class="section-title">支付记录</h4>
          <el-table :data="orderDetail.payments" size="small" empty-text="暂无支付记录">
            <el-table-column prop="transactionId" label="交易号" min-width="180" />
            <el-table-column prop="provider" label="渠道" width="120" />
            <el-table-column label="金额" width="90">
              <template #default="{ row }">{{ formatPrice(row.amountCents) }}</template>
            </el-table-column>
            <el-table-column label="时间" width="170">
              <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
            </el-table-column>
          </el-table>
        </template>
      </div>
    </el-drawer>

    <el-dialog v-model="pickingSlipVisible" title="拣货单" width="720px">
      <template v-if="pickingSlipResult">
        <el-alert type="success" :closable="false" show-icon class="picking-slip-alert">
          <template #title>
            云打印任务已提交（{{ pickingSlipResult.print.provider }}，任务号
            {{ pickingSlipResult.print.jobId }}）·
            {{
              pickingSlipResult.print.isReprint
                ? `重打第 ${pickingSlipResult.print.reprintCount} 次`
                : '首次打印'
            }}
            · 打印时间 {{ formatDateTime(pickingSlipResult.print.printedAt) }}
          </template>
        </el-alert>
        <div class="picking-slip">
          <div class="picking-slip__shop">{{ pickingSlipResult.slip.storeName }}</div>
          <div class="picking-slip__address">{{ pickingSlipResult.slip.storeAddress }}</div>
          <div class="picking-slip__meta">
            <span>订单号：{{ pickingSlipResult.slip.orderNo }}</span>
            <span>下单时间：{{ formatDateTime(pickingSlipResult.slip.createdAt) }}</span>
          </div>
          <div class="picking-slip__meta">
            <span>收货人：{{ pickingSlipResult.slip.receiverName }} / {{ pickingSlipResult.slip.receiverPhone }}</span>
            <span>支付时间：{{ formatDateTime(pickingSlipResult.slip.paidAt) }}</span>
          </div>
          <div class="picking-slip__line">收货地址：{{ pickingSlipResult.slip.addressDetail }}</div>
          <div class="picking-slip__line">订单备注：{{ pickingSlipResult.slip.remark || '无' }}</div>
          <el-table :data="pickingSlipResult.slip.items" size="small" border>
            <el-table-column type="index" label="#" width="50" />
            <el-table-column prop="productName" label="商品" min-width="140" />
            <el-table-column prop="skuName" label="规格" min-width="110" />
            <el-table-column label="数量" width="80">
              <template #default="{ row }">
                {{ row.pricingMode === 'WEIGHT' ? '1 份' : `× ${row.quantity}` }}
              </template>
            </el-table-column>
            <el-table-column label="称重信息" width="160">
              <template #default="{ row }">
                <template v-if="row.pricingMode === 'WEIGHT'">
                  <div>预估 {{ row.estimatedWeightGrams ?? '-' }}g</div>
                  <div v-if="row.actualWeightGrams != null" class="muted">
                    实称 {{ row.actualWeightGrams }}g
                  </div>
                </template>
                <span v-else class="muted">-</span>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </template>
      <template #footer>
        <el-button type="primary" @click="pickingSlipVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </el-container>
</template>

<style scoped>
:global(body) {
  margin: 0;
}

.admin-layout {
  min-height: 100vh;
  background: #f5f7fa;
}

.auth-loading {
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #f5f7fa;
  color: #606266;
  font-size: 14px;
}

.admin-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #ffffff;
  border-bottom: 1px solid var(--el-border-color);
}

.admin-title {
  font-size: 18px;
  font-weight: 600;
}

.admin-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.admin-user {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-left: 12px;
  border-left: 1px solid var(--el-border-color);
}

.admin-user__name {
  font-size: 14px;
  font-weight: 500;
}

.store-select {
  width: 240px;
}

.store-hours {
  margin-top: 0;
}

.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.product-name {
  font-weight: 500;
}

.product-cell {
  display: flex;
  align-items: center;
  gap: 12px;
}

.product-thumb {
  width: 56px;
  height: 56px;
  border-radius: 8px;
  flex-shrink: 0;
}

.product-thumb--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f5f7fa;
  color: #c0c4cc;
  font-size: 12px;
}

.muted {
  margin-top: 2px;
  color: #909399;
  font-size: 12px;
}

.detail-actions {
  display: flex;
  gap: 8px;
  margin-top: 16px;
}

.section-title {
  margin: 20px 0 10px;
  font-size: 14px;
  font-weight: 600;
}

.weight-editor {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}

.evidence-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.evidence-list--large {
  gap: 12px;
}

.evidence-thumb {
  width: 40px;
  height: 40px;
  border-radius: 4px;
  flex-shrink: 0;
}

.evidence-thumb--large {
  width: 120px;
  height: 120px;
  border-radius: 8px;
}

.text-danger {
  color: var(--el-color-danger);
}

.picking-slip-alert {
  margin-bottom: 16px;
}

.picking-slip {
  padding: 20px 24px;
  border: 1px dashed #97a8a0;
  border-radius: 8px;
  background: #fbfdfb;
  color: #1b1f23;
  font-size: 13px;
  line-height: 1.8;
}

.picking-slip__shop {
  font-size: 20px;
  font-weight: 700;
  text-align: center;
}

.picking-slip__address {
  margin-bottom: 12px;
  color: #606266;
  text-align: center;
}

.picking-slip__meta {
  display: flex;
  justify-content: space-between;
  gap: 16px;
}

.picking-slip__line {
  margin-bottom: 4px;
}

.picking-slip .el-table {
  margin: 12px 0;
}
</style>
