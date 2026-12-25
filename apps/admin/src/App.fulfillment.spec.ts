// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App as VueApp } from 'vue';
import ElementPlus from 'element-plus';
import App from './App.vue';
import { ADMIN_TOKEN_KEY } from './auth';

const { confirmMock } = vi.hoisted(() => ({
  confirmMock: vi.fn().mockResolvedValue('confirm'),
}));

vi.mock('element-plus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('element-plus')>();
  return {
    ...actual,
    ElMessageBox: {
      ...actual.ElMessageBox,
      confirm: confirmMock,
    },
  };
});

const store = {
  id: 'store-1',
  name: '本地超市演示店',
  address: '演示路 1 号',
  latitude: 39.9087,
  longitude: 116.3975,
  deliveryRadiusKm: 3,
  isOpen: true,
  openTime: null,
  closeTime: null,
  effectiveOpen: true,
};

function makeOrder() {
  return {
    id: 'order-1',
    orderNo: '202612250001',
    status: 'PICKING',
    totalCents: 1500,
    discountCents: 0,
    customerCouponId: null,
    couponTitle: null,
    couponThresholdCents: null,
    couponDiscountCents: null,
    storeId: 'store-1',
    customerId: 'customer-1',
    receiverName: '张三',
    receiverPhone: '13800138000',
    addressDetail: '演示路 2 号',
    latitude: 39.9097,
    longitude: 116.3975,
    remark: null,
    createdAt: '2026-12-25T03:00:00.000Z',
    updatedAt: '2026-12-25T03:20:00.000Z',
    payExpireAt: '2026-12-25T03:15:00.000Z',
    paidAt: '2026-12-25T03:01:00.000Z',
    cancelledAt: null,
    pickingSlipPrintedAt: null as string | null,
    pickingSlipReprintCount: 0,
    deliveryProvider: null as string | null,
    deliveryOrderId: null as string | null,
    waybillNo: null as string | null,
    courierName: null as string | null,
    courierPhone: null as string | null,
    deliveryRequestedAt: null as string | null,
    items: [
      {
        id: 'item-1',
        productName: '鲜牛奶',
        skuName: '500ml',
        unitPriceCents: 750,
        quantity: 2,
        subtotalCents: 1500,
        pricingMode: 'PIECE',
        estimatedWeightGrams: null,
        actualWeightGrams: null,
        actualSubtotalCents: null,
      },
    ],
    statusLogs: [],
    payments: [],
    refundOrders: [],
    supplements: [],
  };
}

function envelope(data: unknown): Response {
  return new Response(JSON.stringify({ code: 'OK', message: 'ok', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
  await nextTick();
}

async function waitFor<T>(
  assertion: () => T | null | undefined | false,
  timeoutMs = 3000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const result = assertion();
      if (result) {
        return result;
      }
    } catch (error) {
      lastError = error;
    }
    await flush();
  }
  throw lastError ?? new Error('condition not met before timeout');
}

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

let app: VueApp<Element> | null = null;
let container: HTMLDivElement;
let storage: Storage;

function createStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

beforeEach(() => {
  confirmMock.mockClear();
  confirmMock.mockResolvedValue('confirm');
  storage = createStorage();
  vi.stubGlobal('localStorage', storage);
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  localStorage.clear();
  localStorage.setItem(ADMIN_TOKEN_KEY, 'test-admin-token');
  container = document.createElement('div');
  document.body.appendChild(container);
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  app?.unmount();
  app = null;
  container.remove();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

async function mountOrdersTab(
  options: { failDelivery?: boolean } = {},
): Promise<{
  order: ReturnType<typeof makeOrder>;
  fetchMock: ReturnType<typeof vi.fn>;
}> {
  const order = makeOrder();
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};

    if (url.endsWith('/admin/auth/me')) {
      return envelope({ id: 'admin-1', username: 'admin', role: 'ADMIN' });
    }
    if (url.endsWith('/admin/stores')) {
      return envelope([store]);
    }
    if (url.includes('/admin/products')) {
      return envelope([]);
    }
    if (url.endsWith('/admin/categories')) {
      return envelope([]);
    }
    if (url.endsWith('/admin/coupons')) {
      return envelope([]);
    }
    if (url.endsWith('/admin/refunds')) {
      return envelope([]);
    }
    if (url.endsWith('/admin/accounts')) {
      return envelope([]);
    }
    if (url.endsWith('/admin/orders') && method === 'GET') {
      return envelope([structuredClone(order)]);
    }
    if (url.endsWith('/admin/orders/order-1') && method === 'GET') {
      return envelope(structuredClone(order));
    }
    if (url.endsWith('/admin/orders/order-1/picking-slip/print') && method === 'POST') {
      const isReprint = order.pickingSlipPrintedAt !== null;
      const reprintCount = order.pickingSlipReprintCount + (isReprint ? 1 : 0);
      order.pickingSlipPrintedAt = '2026-12-25T04:00:00.000Z';
      order.pickingSlipReprintCount = reprintCount;
      return envelope({
        order: structuredClone(order),
        slip: {
          storeName: store.name,
          storeAddress: store.address,
          orderNo: order.orderNo,
          createdAt: order.createdAt,
          paidAt: order.paidAt,
          receiverName: order.receiverName,
          receiverPhone: order.receiverPhone,
          addressDetail: order.addressDetail,
          remark: order.remark,
          items: order.items,
        },
        print: {
          provider: 'CLOUD_PRINT_MOCK',
          jobId: `mock-print-${order.orderNo}-${reprintCount + 1}`,
          printedAt: order.pickingSlipPrintedAt,
          isReprint,
          printCount: reprintCount + 1,
          reprintCount,
        },
      });
    }
    if (url.endsWith('/admin/orders/order-1/transition') && method === 'POST') {
      if (body.toStatus !== 'DELIVERING') {
        throw new Error(`Unexpected transition: ${body.toStatus}`);
      }
      if (options.failDelivery) {
        return new Response(
          JSON.stringify({
            code: 'DELIVERY_FAILED',
            message: '同城配送服务未配置',
            data: null,
          }),
          { status: 501, headers: { 'Content-Type': 'application/json' } },
        );
      }
      order.status = 'DELIVERING';
      order.deliveryProvider = 'DELIVERY_MOCK';
      order.deliveryOrderId = `mock-delivery-${order.orderNo}`;
      order.waybillNo = 'MOCK20261225120000ABC123';
      order.courierName = 'Mock 骑手 01';
      order.courierPhone = '13800000001';
      order.deliveryRequestedAt = '2026-12-25T04:05:00.000Z';
      return envelope(structuredClone(order));
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  });

  vi.stubGlobal('fetch', fetchMock);
  app = createApp(App).use(ElementPlus);
  app.mount(container);
  await waitFor(() => container.textContent?.includes('本地超市管理后台'));
  await waitFor(() =>
    [...container.querySelectorAll<HTMLElement>('.el-tabs__item')].some(
      (element) => element.textContent?.trim() === '订单',
    ),
  );
  const tab = [...container.querySelectorAll<HTMLElement>('.el-tabs__item')].find(
    (element) => element.textContent?.trim() === '订单',
  );
  tab!.click();
  await waitFor(() => container.textContent?.includes('202612250001'));
  return { order, fetchMock };
}

function findOrderRow(): HTMLElement {
  const row = [...container.querySelectorAll<HTMLElement>('.el-table__row')].find((element) =>
    element.textContent?.includes('202612250001'),
  );
  expect(row).toBeTruthy();
  return row!;
}

function findButton(root: HTMLElement, label: string): HTMLButtonElement {
  const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === label,
  );
  expect(button).toBeTruthy();
  return button!;
}

describe('admin order fulfillment with cloud print and delivery mock', () => {
  it('prints and reprints the picking slip, then ships with a generated waybill', async () => {
    const { fetchMock } = await mountOrdersTab();

    findButton(findOrderRow(), '打印拣货单').click();
    const dialog = await waitFor(() => {
      const element = [...document.querySelectorAll<HTMLElement>('.el-dialog')].find((item) =>
        item.textContent?.includes('拣货单'),
      );
      return element && element.textContent?.includes('mock-print-202612250001-1')
        ? element
        : null;
    });
    expect(dialog.textContent).toContain('云打印任务已提交');
    expect(dialog.textContent).toContain('首次打印');
    expect(dialog.textContent).toContain('鲜牛奶');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/orders/order-1/picking-slip/print',
      expect.objectContaining({ method: 'POST' }),
    );

    await waitFor(() => findButton(findOrderRow(), '重打拣货单'));
    findButton(findOrderRow(), '重打拣货单').click();
    await waitFor(() => container.textContent?.includes('mock-print-202612250001-2'));
    expect(container.textContent).toContain('重打第 1 次');

    findButton(findOrderRow(), '发货').click();
    await waitFor(() => container.textContent?.includes('MOCK20261225120000ABC123'));
    expect(confirmMock).toHaveBeenCalledWith(
      expect.stringContaining('将调用同城配送下单并生成运单号'),
      '订单履约',
      expect.objectContaining({ confirmButtonText: '确认' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/orders/order-1/transition',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ toStatus: 'DELIVERING' }),
      }),
    );
    const row = findOrderRow();
    expect(row.textContent).toContain('配送中');
    expect(row.textContent).toContain('MOCK20261225120000ABC123');
    expect(row.textContent).toContain('Mock 骑手 01 / 13800000001');
  });

  it('shows a clear error message when delivery dispatch fails', async () => {
    await mountOrdersTab({ failDelivery: true });

    findButton(findOrderRow(), '发货').click();
    await waitFor(() => document.body.textContent?.includes('发货失败：同城配送服务未配置'));

    const message = [...document.querySelectorAll<HTMLElement>('.el-message')].find((element) =>
      element.textContent?.includes('发货失败'),
    );
    expect(message?.textContent).toContain('发货失败：同城配送服务未配置');
    expect(findOrderRow().textContent).toContain('拣货中');
    expect(findOrderRow().textContent).not.toContain('MOCK20261225120000ABC123');
  });
});
