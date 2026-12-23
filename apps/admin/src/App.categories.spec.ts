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

interface MockCategory {
  id: string;
  name: string;
  sortOrder: number;
  enabled: boolean;
  productCount: number;
  createdAt: string;
  updatedAt: string;
}

interface MockProduct {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  category: { id: string; name: string; enabled: boolean } | null;
  status: 'ON_SALE';
  createdAt: string;
  images: [];
  skus: Array<{
    id: string;
    name: string;
    priceCents: number;
    pricingMode: 'PIECE';
    status: 'ON_SALE';
    stock: number;
    reserved: number;
  }>;
}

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

function categoryFixture(
  id: string,
  name: string,
  sortOrder: number,
  enabled: boolean,
  productCount = 0,
): MockCategory {
  return {
    id,
    name,
    sortOrder,
    enabled,
    productCount,
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  };
}

function productFixture(categories: MockCategory[], categoryId: string | null): MockProduct {
  const category = categories.find((item) => item.id === categoryId) ?? null;
  return {
    id: 'product-1',
    name: '红富士苹果',
    description: '脆甜多汁',
    categoryId: category?.id ?? null,
    category: category
      ? { id: category.id, name: category.name, enabled: category.enabled }
      : null,
    status: 'ON_SALE',
    createdAt: '2026-12-23T00:00:00.000Z',
    images: [],
    skus: [
      {
        id: 'sku-1',
        name: '标准规格',
        priceCents: 1290,
        pricingMode: 'PIECE',
        status: 'ON_SALE',
        stock: 10,
        reserved: 0,
      },
    ],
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

function createFetchMock(options: {
  role?: 'ADMIN' | 'STAFF';
  categories?: MockCategory[];
  products?: MockProduct[];
} = {}) {
  const role = options.role ?? 'ADMIN';
  const categories = options.categories ?? [
    categoryFixture('cat-fruit', '新鲜水果', 10, true, 2),
    categoryFixture('cat-snacks', '零食', 15, true),
    categoryFixture('cat-season', '季节限定', 20, false),
  ];
  const products = options.products ?? [productFixture(categories, 'cat-fruit')];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};

    if (url.endsWith('/admin/auth/me')) {
      return envelope({ id: `${role.toLowerCase()}-1`, username: 'tester', role });
    }
    if (url.endsWith('/admin/stores')) {
      return envelope([store]);
    }
    if (url.includes('/admin/stores/') && method === 'PATCH') {
      Object.assign(store, body, {
        effectiveOpen: body.isOpen ?? store.isOpen,
      });
      return envelope({ ...store });
    }
    if (url.endsWith('/admin/categories') && method === 'GET') {
      return envelope([...categories]);
    }
    if (url.endsWith('/admin/categories') && method === 'POST') {
      const created = categoryFixture('cat-created', body.name, body.sortOrder, body.enabled);
      categories.push(created);
      return envelope(created);
    }
    if (url.includes('/admin/categories/') && method === 'PATCH') {
      const id = decodeURIComponent(url.split('/admin/categories/')[1] ?? '');
      const target = categories.find((item) => item.id === id);
      if (!target) {
        throw new Error(`category not found: ${id}`);
      }
      Object.assign(target, body);
      return envelope(target);
    }
    if (url.includes('/admin/categories/') && method === 'DELETE') {
      const id = decodeURIComponent(url.split('/admin/categories/')[1] ?? '');
      const index = categories.findIndex((item) => item.id === id);
      const [removed] = categories.splice(index, 1);
      for (const product of products) {
        if (product.categoryId === id) {
          product.categoryId = null;
          product.category = null;
        }
      }
      return envelope({
        id,
        name: removed?.name ?? '',
        uncategorizedProductCount: 1,
      });
    }
    if (url.includes('/admin/products') && method === 'GET') {
      return envelope(products.map((product) => ({ ...product })));
    }
    if (url.endsWith('/admin/products') && method === 'POST') {
      const category = categories.find((item) => item.id === body.categoryId) ?? null;
      const created: MockProduct = {
        id: 'product-created',
        name: body.name,
        description: body.description ?? null,
        categoryId: category?.id ?? null,
        category: category
          ? { id: category.id, name: category.name, enabled: category.enabled }
          : null,
        status: 'ON_SALE',
        createdAt: '2026-12-23T01:00:00.000Z',
        images: [],
        skus: [
          {
            id: 'sku-created',
            name: body.skus[0].name,
            priceCents: body.skus[0].priceCents,
            pricingMode: body.skus[0].pricingMode,
            status: 'ON_SALE',
            stock: body.skus[0].stock,
            reserved: 0,
          },
        ],
      };
      products.unshift(created);
      return envelope(created);
    }
    if (url.includes('/admin/products/') && method === 'PATCH') {
      const id = decodeURIComponent(url.split('/admin/products/')[1] ?? '');
      const target = products.find((item) => item.id === id);
      if (!target) {
        throw new Error(`product not found: ${id}`);
      }
      const category =
        body.categoryId === null
          ? null
          : categories.find((item) => item.id === body.categoryId) ?? target.category;
      target.name = body.name ?? target.name;
      target.description = body.description ?? target.description;
      target.categoryId = category?.id ?? null;
      target.category = category
        ? { id: category.id, name: category.name, enabled: category.enabled }
        : null;
      return envelope({
        id: target.id,
        name: target.name,
        description: target.description,
        categoryId: target.categoryId,
        category: target.category,
        status: target.status,
        updatedAt: '2026-12-23T02:00:00.000Z',
        images: target.images,
      });
    }
    if (url.endsWith('/admin/orders')) {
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
    throw new Error(`Unexpected request: ${method} ${url}`);
  });
  return { fetchMock, categories, products };
}

async function mountApp(fetchMock: ReturnType<typeof createFetchMock>['fetchMock']): Promise<void> {
  vi.stubGlobal('fetch', fetchMock);
  app = createApp(App).use(ElementPlus);
  app.mount(container);
  await waitFor(() => container.textContent?.includes('本地超市管理后台'));
  await waitFor(() => container.textContent?.includes('商品与库存'));
}

function findButton(scope: ParentNode, text: string): HTMLButtonElement {
  const button = [...scope.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.textContent?.trim() === text,
  );
  expect(button, `button ${text}`).toBeTruthy();
  return button!;
}

function findTab(name: string): HTMLElement {
  const tab = [...container.querySelectorAll<HTMLElement>('.el-tabs__item')].find(
    (element) => element.textContent?.trim() === name,
  );
  expect(tab, `tab ${name}`).toBeTruthy();
  return tab!;
}

function findPane(name: string): HTMLElement {
  const pane = container.querySelector<HTMLElement>(`#pane-${name}`);
  expect(pane, `pane ${name}`).toBeTruthy();
  return pane!;
}

function findRow(text: string, scope: ParentNode = container): HTMLTableRowElement {
  const row = [...scope.querySelectorAll<HTMLTableRowElement>('.el-table__row')].find(
    (item) => item.textContent?.includes(text),
  );
  expect(row, `row ${text}`).toBeTruthy();
  return row!;
}

function findDialog(title: string): HTMLElement {
  const dialogs = [...document.querySelectorAll<HTMLElement>('.el-dialog')].filter(
    (dialog) => dialog.textContent?.includes(title),
  );
  const visible = dialogs.filter((dialog) => {
    const overlay = dialog.closest<HTMLElement>('.el-overlay');
    return !overlay || overlay.style.display !== 'none';
  });
  const dialog = visible[visible.length - 1] ?? dialogs[dialogs.length - 1];
  expect(dialog, `dialog ${title}`).toBeTruthy();
  return dialog!;
}

function formItem(scope: ParentNode, label: string): HTMLElement {
  const item = [...scope.querySelectorAll<HTMLElement>('.el-form-item')].find((element) =>
    element.querySelector('.el-form-item__label')?.textContent?.includes(label),
  );
  expect(item, `form item ${label}`).toBeTruthy();
  return item!;
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function selectOption(
  scope: ParentNode,
  label: string,
  optionText: string,
): Promise<void> {
  const select = formItem(scope, label).querySelector<HTMLElement>('.el-select__wrapper');
  expect(select, `select ${label}`).toBeTruthy();
  select!.click();
  await flush();
  const option = await waitFor(() => {
    const options = [
      ...document.querySelectorAll<HTMLElement>('.el-select-dropdown__item'),
    ].filter(
      (item) =>
        item.textContent?.trim() === optionText &&
        item.closest<HTMLElement>('.el-select-dropdown')?.style.display !== 'none',
    );
    return options[options.length - 1] ?? null;
  });
  option.click();
  await flush();
}

async function openCategoriesTab(): Promise<void> {
  findTab('商品分类').click();
  await flush();
}

describe('admin category management UI', () => {
  it('lists categories and supports create, edit and delete interactions', async () => {
    const { fetchMock, categories } = createFetchMock();
    await mountApp(fetchMock);
    await openCategoriesTab();
    const pane = findPane('categories');

    const fruitRow = await waitFor(() => findRow('新鲜水果', pane));
    expect(fruitRow.textContent).toContain('启用');
    const seasonRow = await waitFor(() => findRow('季节限定', pane));
    expect(seasonRow.textContent).toContain('停用');

    findButton(pane, '新增分类').click();
    let dialog = await waitFor(() => findDialog('新增分类'));
    const nameInput = formItem(dialog, '分类名称').querySelector<HTMLInputElement>('input');
    expect(nameInput).toBeTruthy();
    setInputValue(nameInput!, '烘焙零食');
    await flush();
    findButton(dialog, '保存').click();

    await waitFor(() =>
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith('/admin/categories') && init?.method === 'POST',
      ),
    );
    const createCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/admin/categories') && init?.method === 'POST',
    );
    expect(JSON.parse(String(createCall?.[1]?.body))).toEqual({
      name: '烘焙零食',
      sortOrder: 0,
      enabled: true,
    });
    await waitFor(() => findRow('烘焙零食', pane));

    const createdRow = findRow('烘焙零食', pane);
    findButton(createdRow, '编辑').click();
    dialog = await waitFor(() => findDialog('编辑分类'));
    const editInput = formItem(dialog, '分类名称').querySelector<HTMLInputElement>('input');
    setInputValue(editInput!, '烘焙优选');
    await flush();
    findButton(dialog, '保存').click();

    await waitFor(() =>
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes('/admin/categories/cat-created') && init?.method === 'PATCH',
      ),
    );
    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).includes('/admin/categories/cat-created') && init?.method === 'PATCH',
    );
    expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({
      name: '烘焙优选',
      sortOrder: 0,
      enabled: true,
    });
    await waitFor(() => findRow('烘焙优选', pane));

    const updatedRow = findRow('烘焙优选', pane);
    findButton(updatedRow, '删除').click();
    await waitFor(() => confirmMock.mock.calls.length > 0);
    expect(String(confirmMock.mock.calls[0]?.[0])).toContain('商品会保留');

    await waitFor(() =>
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes('/admin/categories/cat-created') && init?.method === 'DELETE',
      ),
    );
    await waitFor(() => !categories.some((category) => category.id === 'cat-created'));
    await waitFor(
      () =>
        ![...pane.querySelectorAll<HTMLTableRowElement>('.el-table__row')].some((row) =>
          row.textContent?.includes('烘焙优选'),
        ),
    );
  });

  it('selects a category when creating and editing a product', async () => {
    const { fetchMock } = createFetchMock();
    await mountApp(fetchMock);
    const pane = findPane('products');
    await waitFor(() => findRow('红富士苹果', pane));

    findButton(pane, '新增商品').click();
    let dialog = await waitFor(() => findDialog('新增商品'));
    expect(dialog.textContent).toContain('商品分类');
    await selectOption(dialog, '商品分类', '零食');
    const nameInput = formItem(dialog, '商品名称').querySelector<HTMLInputElement>('input');
    const skuInput = formItem(dialog, '规格名称').querySelector<HTMLInputElement>('input');
    setInputValue(nameInput!, '原味薯片');
    setInputValue(skuInput!, '袋装 100g');
    await flush();
    findButton(dialog, '保存').click();

    await waitFor(() =>
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith('/admin/products') && init?.method === 'POST',
      ),
    );
    const createCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith('/admin/products') && init?.method === 'POST',
    );
    expect(JSON.parse(String(createCall?.[1]?.body))).toMatchObject({
      name: '原味薯片',
      categoryId: 'cat-snacks',
    });
    await waitFor(() => findRow('原味薯片', pane));

    const row = findRow('红富士苹果', pane);
    findButton(row, '编辑商品').click();
    dialog = await waitFor(() => findDialog('编辑商品'));
    expect(dialog.textContent).toContain('商品分类');
    await selectOption(dialog, '商品分类', '零食');
    findButton(dialog, '保存').click();

    await waitFor(() =>
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes('/admin/products/product-1') && init?.method === 'PATCH',
      ),
    );
    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).includes('/admin/products/product-1') && init?.method === 'PATCH',
    );
    expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({
      name: '红富士苹果',
      categoryId: 'cat-snacks',
    });
  });

  it('updates store business hours from the header config dialog', async () => {
    const { fetchMock } = createFetchMock();
    await mountApp(fetchMock);
    await waitFor(() => container.textContent?.includes('全天营业'));

    findButton(container, '门店配置').click();
    const dialog = await waitFor(() => findDialog('门店配置'));
    const openInput = formItem(dialog, '营业开始时间').querySelector<HTMLInputElement>('input');
    const closeInput = formItem(dialog, '营业结束时间').querySelector<HTMLInputElement>('input');
    setInputValue(openInput!, '08:00');
    setInputValue(closeInput!, '22:00');
    await flush();
    findButton(dialog, '保存').click();

    await waitFor(() =>
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes('/admin/stores/store-1') && init?.method === 'PATCH',
      ),
    );
    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).includes('/admin/stores/store-1') && init?.method === 'PATCH',
    );
    expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({
      isOpen: true,
      deliveryRadiusKm: 3,
      openTime: '08:00',
      closeTime: '22:00',
    });
    await waitFor(() => container.textContent?.includes('08:00–22:00'));
  });

  it('hides category management from STAFF accounts', async () => {
    const { fetchMock } = createFetchMock({ role: 'STAFF' });
    await mountApp(fetchMock);
    await waitFor(() => container.textContent?.includes('员工'));

    expect(findTab('商品与库存')).toBeTruthy();
    expect(
      [...container.querySelectorAll<HTMLElement>('.el-tabs__item')].some(
        (element) => element.textContent?.trim() === '商品分类',
      ),
    ).toBe(false);
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes('/admin/categories')),
    ).toBe(false);
  });
});
