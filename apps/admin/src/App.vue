<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { formatPrice } from '@supermarket/shared';
import {
  adminApi,
  type AdminCoupon,
  type AdminCustomer,
  type AdminOrder,
  type AdminOrderDetail,
  type AdminProduct,
  type AdminSku,
  type OrderTransitionTarget,
  type SaleStatus,
  type Store,
} from './api/admin';

interface SkuRow {
  productId: string;
  productName: string;
  description: string | null;
  sku: AdminSku;
}

const activeTab = ref('products');
const stores = ref<Store[]>([]);
const selectedStoreId = ref('');
const products = ref<AdminProduct[]>([]);
const orders = ref<AdminOrder[]>([]);
const coupons = ref<AdminCoupon[]>([]);
const customers = ref<AdminCustomer[]>([]);
const loadingProducts = ref(false);
const loadingOrders = ref(false);
const loadingCoupons = ref(false);

const skuRows = computed<SkuRow[]>(() =>
  products.value.flatMap((product) =>
    product.skus.map((sku) => ({
      productId: product.id,
      productName: product.name,
      description: product.description,
      sku,
    })),
  ),
);

const selectedStore = computed(() =>
  stores.value.find((store) => store.id === selectedStoreId.value),
);

function showError(error: unknown, fallback: string): void {
  ElMessage.error(error instanceof Error ? error.message : fallback);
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

const createDialogVisible = ref(false);
const creating = ref(false);
const createForm = reactive({
  name: '',
  description: '',
  skuName: '',
  priceCents: 100,
  stock: 10,
});

function openCreateDialog(): void {
  if (!selectedStoreId.value) {
    ElMessage.warning('请先选择门店');
    return;
  }
  createForm.name = '';
  createForm.description = '';
  createForm.skuName = '';
  createForm.priceCents = 100;
  createForm.stock = 10;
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
      skus: [
        {
          name: createForm.skuName.trim(),
          priceCents: createForm.priceCents,
          stock: createForm.stock,
        },
      ],
    });
    ElMessage.success('商品已创建');
    createDialogVisible.value = false;
    await loadProducts();
  } catch (error) {
    showError(error, '创建商品失败');
  } finally {
    creating.value = false;
  }
}

const editDialogVisible = ref(false);
const savingEdit = ref(false);
const editForm = reactive({
  skuId: '',
  productName: '',
  name: '',
  priceCents: 0,
  status: 'ON_SALE' as SaleStatus,
});

function openEditDialog(row: SkuRow): void {
  editForm.skuId = row.sku.id;
  editForm.productName = row.productName;
  editForm.name = row.sku.name;
  editForm.priceCents = row.sku.priceCents;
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

function nextTransition(status: string): { toStatus: OrderTransitionTarget; label: string } | null {
  switch (status) {
    case 'PAID':
      return { toStatus: 'PICKING', label: '开始拣货' };
    case 'PICKING':
      return { toStatus: 'DELIVERING', label: '开始配送' };
    case 'DELIVERING':
      return { toStatus: 'COMPLETED', label: '完成' };
    default:
      return null;
  }
}

const transitioningId = ref('');
const detailVisible = ref(false);
const loadingDetail = ref(false);
const orderDetail = ref<AdminOrderDetail | null>(null);

async function loadOrderDetail(orderId: string): Promise<void> {
  loadingDetail.value = true;
  try {
    orderDetail.value = await adminApi.getOrder(orderId);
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

async function transitionOrder(order: AdminOrder): Promise<void> {
  const action = nextTransition(order.status);
  if (!action) {
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认将订单 ${order.orderNo} 执行「${action.label}」吗？`,
      '订单履约',
      { type: 'warning', confirmButtonText: '确认', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }

  transitioningId.value = order.id;
  try {
    await adminApi.transitionOrder(order.id, action.toStatus);
    ElMessage.success(`已${action.label}`);
    await loadOrders();
    if (detailVisible.value && orderDetail.value?.id === order.id) {
      await loadOrderDetail(order.id);
    }
  } catch (error) {
    showError(error, '订单状态更新失败');
  } finally {
    transitioningId.value = '';
  }
}

onMounted(async () => {
  await loadStores();
  await Promise.all([loadOrders(), loadCoupons()]);
});
</script>

<template>
  <el-container class="admin-layout">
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
            :label="`${store.name}${store.isOpen ? '' : '（休息中）'}`"
            :value="store.id"
          />
        </el-select>
        <el-tag v-if="selectedStore" :type="selectedStore.isOpen ? 'success' : 'info'">
          {{ selectedStore.isOpen ? '营业中' : '休息中' }}
        </el-tag>
      </div>
    </el-header>

    <el-main>
      <el-card shadow="never">
        <el-tabs v-model="activeTab">
          <el-tab-pane label="商品与库存" name="products">
            <div class="toolbar">
              <el-button type="primary" @click="openCreateDialog">新增商品</el-button>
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
                  <div class="product-name">{{ row.productName }}</div>
                  <div v-if="row.description" class="muted">{{ row.description }}</div>
                </template>
              </el-table-column>
              <el-table-column prop="sku.name" label="规格" min-width="120" />
              <el-table-column label="价格" width="120">
                <template #default="{ row }">{{ formatPrice(row.sku.priceCents) }}</template>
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
              <el-table-column label="操作" width="180">
                <template #default="{ row }">
                  <el-button link type="primary" @click="openEditDialog(row)">编辑</el-button>
                  <el-button link type="primary" @click="openStockDialog(row)">改库存</el-button>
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
              <el-table-column label="支付时间" width="190">
                <template #default="{ row }">{{ formatDateTime(row.paidAt) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="230" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" @click="openOrderDetail(row)">详情</el-button>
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

          <el-tab-pane label="优惠券" name="coupons">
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
        </el-tabs>
      </el-card>
    </el-main>

    <el-dialog v-model="createDialogVisible" title="新增商品" width="460px">
      <el-form label-width="100px">
        <el-form-item label="商品名称" required>
          <el-input v-model="createForm.name" maxlength="100" placeholder="例如：农夫山泉 550ml" />
        </el-form-item>
        <el-form-item label="商品描述">
          <el-input v-model="createForm.description" maxlength="500" placeholder="可选" />
        </el-form-item>
        <el-form-item label="规格名称" required>
          <el-input v-model="createForm.skuName" maxlength="100" placeholder="例如：550ml/瓶" />
        </el-form-item>
        <el-form-item label="价格（分）" required>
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

    <el-dialog v-model="editDialogVisible" title="编辑 SKU" width="440px">
      <el-form label-width="100px">
        <el-form-item label="商品">
          <span>{{ editForm.productName }}</span>
        </el-form-item>
        <el-form-item label="规格名称" required>
          <el-input v-model="editForm.name" maxlength="100" />
        </el-form-item>
        <el-form-item label="价格（分）" required>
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

    <el-drawer v-model="detailVisible" title="订单详情" size="640px">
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
            <el-button :loading="loadingDetail" @click="loadOrderDetail(orderDetail.id)">
              刷新
            </el-button>
          </div>

          <h4 class="section-title">商品明细</h4>
          <el-table :data="orderDetail.items" size="small">
            <el-table-column prop="productName" label="商品" />
            <el-table-column prop="skuName" label="规格" />
            <el-table-column label="单价" width="90">
              <template #default="{ row }">{{ formatPrice(row.unitPriceCents) }}</template>
            </el-table-column>
            <el-table-column prop="quantity" label="数量" width="70" />
            <el-table-column label="小计" width="90">
              <template #default="{ row }">{{ formatPrice(row.subtotalCents) }}</template>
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

.store-select {
  width: 240px;
}

.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.product-name {
  font-weight: 500;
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
</style>
