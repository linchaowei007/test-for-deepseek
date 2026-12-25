// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App as VueApp } from 'vue';
import ElementPlus from 'element-plus';
import App from './App.vue';
import { ADMIN_TOKEN_KEY } from './auth';

const evidenceOne = {
  id: 'img-1',
  objectKey: 'refunds/evidence-one.png',
  url: '/api/v1/uploads/refunds/evidence-one.png',
  sortOrder: 0,
};
const evidenceTwo = {
  id: 'img-2',
  objectKey: 'refunds/evidence-two.png',
  url: '/api/v1/uploads/refunds/evidence-two.png',
  sortOrder: 0,
};
const evidenceThree = {
  id: 'img-3',
  objectKey: 'refunds/evidence-three.png',
  url: '/api/v1/uploads/refunds/evidence-three.png',
  sortOrder: 0,
};

const pendingRefund = {
  id: 'refund-1',
  refundNo: 'RF202612190001',
  orderId: 'order-1',
  orderItemId: null,
  customerId: 'customer-1',
  type: 'AFTER_SALE',
  status: 'PENDING',
  amountCents: 1580,
  reason: '外包装破损，附凭证申请售后',
  fromStatus: 'COMPLETED',
  providerRefundNo: null,
  evidenceImages: [evidenceOne],
  createdAt: '2026-12-19T14:29:54.000Z',
  updatedAt: '2026-12-19T14:29:54.000Z',
  processedAt: null,
  order: {
    id: 'order-1',
    orderNo: '20261219222802159577',
    status: 'COMPLETED',
    totalCents: 1580,
    discountCents: 0,
    customerId: 'customer-1',
    receiverName: '张三',
  },
};

const successRefund = {
  id: 'refund-2',
  refundNo: 'RF202612190002',
  orderId: 'order-2',
  orderItemId: null,
  customerId: 'customer-1',
  type: 'AFTER_SALE',
  status: 'SUCCESS',
  amountCents: 500,
  reason: '少送商品',
  fromStatus: 'COMPLETED',
  providerRefundNo: 'mock-refund-RF202612190002',
  evidenceImages: [evidenceTwo],
  createdAt: '2026-12-18T10:00:00.000Z',
  updatedAt: '2026-12-18T10:01:00.000Z',
  processedAt: '2026-12-18T10:01:00.000Z',
  order: {
    id: 'order-2',
    orderNo: '20261218090000000001',
    status: 'COMPLETED',
    totalCents: 1000,
    discountCents: 0,
    customerId: 'customer-1',
    receiverName: '李四',
  },
};

const orderDetail = {
  ...successRefund.order,
  storeId: 'store-1',
  addressDetail: '演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
  remark: null,
  createdAt: '2026-12-18T09:00:00.000Z',
  updatedAt: '2026-12-18T10:01:00.000Z',
  payExpireAt: '2026-12-18T09:15:00.000Z',
  paidAt: '2026-12-18T09:01:00.000Z',
  cancelledAt: null,
  customerCouponId: null,
  couponTitle: null,
  couponThresholdCents: null,
  couponDiscountCents: null,
  items: [],
  statusLogs: [],
  payments: [],
  refundOrders: [{ ...successRefund, evidenceImages: [evidenceThree] }],
  supplements: [],
};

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

async function waitFor<T>(assertion: () => T | null | undefined | false, timeoutMs = 3000): Promise<T> {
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

function createFetchMock(refunds = [pendingRefund, successRefund]) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.endsWith('/admin/auth/me')) {
      return envelope({ id: 'admin-1', username: 'admin', role: 'ADMIN' });
    }
    if (url.endsWith('/admin/stores')) {
      return envelope([
        {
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
        },
      ]);
    }
    if (url.includes('/admin/products')) {
      return envelope([]);
    }
    if (url.endsWith('/admin/categories')) {
      return envelope([]);
    }
    if (url.endsWith('/admin/orders')) {
      return envelope([]);
    }
    if (url.endsWith('/admin/coupons')) {
      return envelope([]);
    }
    if (url.endsWith('/admin/refunds')) {
      return envelope(refunds);
    }
    if (url.endsWith('/admin/refunds/refund-1')) {
      return envelope(pendingRefund);
    }
    if (url.endsWith('/admin/orders/order-2')) {
      return envelope(orderDetail);
    }
    if (url.endsWith('/admin/accounts')) {
      return envelope([]);
    }
    throw new Error(`Unexpected request: ${url}`);
  });
}

async function mountApp(fetchMock: ReturnType<typeof createFetchMock>): Promise<void> {
  vi.stubGlobal('fetch', fetchMock);
  app = createApp(App).use(ElementPlus);
  app.mount(container);
  await waitFor(() => container.textContent?.includes('本地超市管理后台'));
  await waitFor(() => container.textContent?.includes('售后退款'));
}

async function openRefundsTab(): Promise<void> {
  const tab = [...container.querySelectorAll<HTMLElement>('.el-tabs__item')].find(
    (element) => element.textContent?.trim() === '售后退款',
  );
  expect(tab).toBeTruthy();
  tab!.click();
  await flush();
}

describe('admin refund evidence page interaction', () => {
  it('renders evidence thumbnails in the refund list and loads them in the detail dialog', async () => {
    const fetchMock = createFetchMock();
    await mountApp(fetchMock);
    await openRefundsTab();

    const refundRow = await waitFor(() =>
      [...container.querySelectorAll<HTMLElement>('.el-table__row')].find((row) =>
        row.textContent?.includes('外包装破损，附凭证申请售后'),
      ),
    );
    const thumb = refundRow.querySelector<HTMLImageElement>('.evidence-thumb img');
    expect(thumb).toBeTruthy();
    expect(thumb?.getAttribute('src')).toContain('/api/v1/uploads/refunds/evidence-one.png');

    const detailButton = [...refundRow.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === '详情',
    );
    expect(detailButton).toBeTruthy();
    detailButton!.click();

    const dialog = await waitFor(() => {
      const element = [...document.querySelectorAll<HTMLElement>('.el-dialog')].find((item) =>
        item.textContent?.includes('退款详情'),
      );
      return element && element.querySelector('.evidence-thumb--large img') ? element : null;
    });
    expect(dialog.textContent).toContain('RF202612190001');
    expect(dialog.textContent).toContain('外包装破损，附凭证申请售后');
    const largeImage = dialog.querySelector<HTMLImageElement>('.evidence-thumb--large img');
    expect(largeImage?.getAttribute('src')).toContain('/api/v1/uploads/refunds/evidence-one.png');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/refunds/refund-1',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-admin-token' }),
      }),
    );
  });

  it('reminds admins about pending refunds overdue for more than 24 hours', async () => {
    const freshPendingRefund = {
      ...pendingRefund,
      id: 'refund-3',
      refundNo: 'RF202612250001',
      reason: '刚提交的售后申请',
      createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    };
    const fetchMock = createFetchMock([pendingRefund, freshPendingRefund, successRefund]);
    await mountApp(fetchMock);
    await openRefundsTab();

    const alert = await waitFor(() =>
      container.querySelector<HTMLElement>('.refund-overdue-alert'),
    );
    expect(alert.textContent).toContain('1 笔待处理退款超过 24 小时未处理');
    expect(alert.textContent).toContain('对应订单将持续停留在配送中');

    const overdueRow = await waitFor(() =>
      [...container.querySelectorAll<HTMLElement>('.el-table__row')].find((row) =>
        row.textContent?.includes('RF202612190001'),
      ),
    );
    expect(overdueRow.querySelector('.refund-overdue-tag')?.textContent).toContain(
      '超时未处理',
    );

    const freshRow = await waitFor(() =>
      [...container.querySelectorAll<HTMLElement>('.el-table__row')].find((row) =>
        row.textContent?.includes('RF202612250001'),
      ),
    );
    expect(freshRow.querySelector('.refund-overdue-tag')).toBeNull();
  });

  it('renders evidence thumbnails in the order detail refund records', async () => {
    const fetchMock = createFetchMock();
    await mountApp(fetchMock);
    await openRefundsTab();

    const refundRow = await waitFor(() =>
      [...container.querySelectorAll<HTMLElement>('.el-table__row')].find((row) =>
        row.textContent?.includes('少送商品'),
      ),
    );
    const viewOrderButton = [...refundRow.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === '查看订单',
    );
    expect(viewOrderButton).toBeTruthy();
    viewOrderButton!.click();

    const drawer = await waitFor(() => {
      const element = [...document.querySelectorAll<HTMLElement>('.el-drawer')].find((item) =>
        item.textContent?.includes('订单详情'),
      );
      return element && element.querySelector('.evidence-thumb img') ? element : null;
    });
    expect(drawer.textContent).toContain('少送商品');
    const thumb = drawer.querySelector<HTMLImageElement>('.evidence-thumb img');
    expect(thumb?.getAttribute('src')).toContain('/api/v1/uploads/refunds/evidence-three.png');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/orders/order-2',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-admin-token' }),
      }),
    );
  });
});
