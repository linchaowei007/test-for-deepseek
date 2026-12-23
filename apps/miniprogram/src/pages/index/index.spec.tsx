// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { StorefrontCategory, StorefrontProduct, StorefrontResponse } from '../../api/types';
import Index from './index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  navigateTo: vi.fn(),
  showToast: vi.fn(),
  reachBottomRef: { current: null as null | (() => void) },
  listStores: vi.fn(),
  listStorefrontCategories: vi.fn(),
  getStorefront: vi.fn(),
  addToCart: vi.fn(),
  getCartCount: vi.fn(() => 0),
}));

vi.mock('@tarojs/taro', async () => {
  const React = await import('react');
  return {
    default: {
      navigateTo: mocks.navigateTo,
      showToast: mocks.showToast,
    },
    useLoad: (callback: () => void) => {
      React.useEffect(() => {
        callback();
      }, []);
    },
    useDidShow: (callback: () => void) => {
      React.useEffect(() => {
        callback();
      }, []);
    },
    useReachBottom: (callback: () => void) => {
      mocks.reachBottomRef.current = callback;
    },
  };
});

vi.mock('@tarojs/components', async () => {
  const React = await import('react');
  type BasicProps = {
    children?: React.ReactNode;
    className?: string;
    onClick?: (event: { stopPropagation: () => void }) => void;
    style?: React.CSSProperties;
  };
  const View = ({ children, className, onClick, style }: BasicProps) =>
    React.createElement('div', { className, onClick, style }, children);
  const Text = ({ children, className }: BasicProps) =>
    React.createElement('span', { className }, children);
  const ScrollView = ({ children, className }: BasicProps) =>
    React.createElement('div', { className }, children);
  const Image = ({ className, src }: { className?: string; src?: string }) =>
    React.createElement('img', { className, src, alt: '' });
  const Input = ({
    className,
    value,
    placeholder,
    onInput,
    onConfirm,
  }: {
    className?: string;
    value?: string;
    placeholder?: string;
    onInput?: (event: { detail: { value: string } }) => void;
    onConfirm?: () => void;
  }) =>
    React.createElement('input', {
      className,
      value: value ?? '',
      placeholder,
      onChange: (event: { target: { value: string } }) => {
        onInput?.({ detail: { value: event.target.value } });
      },
      onKeyDown: (event: { key: string }) => {
        if (event.key === 'Enter') {
          onConfirm?.();
        }
      },
    });
  return { View, Text, Image, Input, ScrollView };
});

vi.mock('../../api/http', () => ({
  getErrorMessage: (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback,
  resolveAssetUrl: (url: string | null | undefined) => url ?? '',
}));

vi.mock('../../api/shop', () => ({
  listStores: mocks.listStores,
  listStorefrontCategories: mocks.listStorefrontCategories,
  getStorefront: mocks.getStorefront,
}));

vi.mock('../../cart', () => ({
  addToCart: mocks.addToCart,
  getCartCount: mocks.getCartCount,
}));

vi.mock('./index.scss', () => ({}));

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

const categories: StorefrontCategory[] = [
  { id: 'fruit', name: '新鲜水果', sortOrder: 10, productCount: 2 },
  { id: 'dairy', name: '乳品', sortOrder: 20, productCount: 2 },
];

function makeProduct(id: string, name: string, categoryId: string | null): StorefrontProduct {
  return {
    id,
    name,
    description: `${name}描述`,
    categoryId,
    images: [{ url: `/api/v1/uploads/products/${id}.png`, objectKey: `products/${id}.png` }],
    skus: [
      {
        id: `sku-${id}`,
        name: '标准规格',
        priceCents: 990,
        pricingMode: 'PIECE',
        availableStock: 10,
      },
    ],
  };
}

const allProducts = Array.from({ length: 12 }, (_, index) =>
  makeProduct(`all-${index + 1}`, index === 0 ? '农夫山泉 550ml' : `全部商品${index + 1}`, null),
);
const fruitProducts = [
  makeProduct('fruit-1', '烟台红富士苹果', 'fruit'),
  makeProduct('fruit-2', '本地草莓', 'fruit'),
];
const dairyProducts = [
  makeProduct('milk-1', '100%纯牛奶', 'dairy'),
  makeProduct('milk-2', '1000ml家庭装牛奶', 'dairy'),
];
const percentProduct = [makeProduct('milk-1', '100%纯牛奶', 'dairy')];

function pageResult(
  products: StorefrontProduct[],
  page: number,
  pageSize: number,
  total = products.length,
): StorefrontResponse {
  return {
    store,
    products,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
      hasMore: page * pageSize < total,
    },
  };
}

function createStorefrontMock() {
  mocks.getStorefront.mockImplementation(
    async (_storeId: string, query: Record<string, unknown> = {}) => {
      const categoryId = query.categoryId as string | undefined;
      const keyword = query.keyword as string | undefined;
      const page = (query.page as number | undefined) ?? 1;
      const pageSize = (query.pageSize as number | undefined) ?? 10;

      if (keyword === '100%') {
        return pageResult(percentProduct, page, pageSize);
      }
      if (keyword === '不存在的商品xyz') {
        return pageResult([], page, pageSize);
      }
      if (categoryId === 'dairy' && keyword === '牛奶') {
        return pageResult(dairyProducts, page, pageSize);
      }
      if (categoryId === 'dairy') {
        return pageResult(dairyProducts, page, pageSize);
      }
      if (categoryId === 'fruit') {
        return pageResult(fruitProducts, page, pageSize);
      }
      if (page === 2) {
        return pageResult(allProducts.slice(10), page, pageSize, allProducts.length);
      }
      return pageResult(allProducts.slice(0, 10), page, pageSize, allProducts.length);
    },
  );
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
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

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCartCount.mockReturnValue(0);
  mocks.listStores.mockResolvedValue([store]);
  mocks.listStorefrontCategories.mockResolvedValue(categories);
  createStorefrontMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  document.body.innerHTML = '';
});

function productNames(): string[] {
  return Array.from(container.querySelectorAll('.product-card__name')).map(
    (element) => element.textContent?.trim() ?? '',
  );
}

function findCategoryTab(name: string): HTMLElement {
  const tab = Array.from(container.querySelectorAll<HTMLElement>('.category-tab')).find(
    (element) => element.textContent?.includes(name),
  );
  expect(tab, `category tab ${name}`).toBeTruthy();
  return tab!;
}

async function click(element: Element | null): Promise<void> {
  expect(element).toBeTruthy();
  await act(async () => {
    element!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await flush();
}

async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
}

describe('mini program home category and search interactions', () => {
  it('loads categories and products, filters categories, paginates and searches', async () => {
    await act(async () => {
      root.render(<Index />);
    });
    await waitFor(() => productNames().length === 10);

    expect(container.textContent).toContain('本地超市演示店');
    expect(container.textContent).toContain('营业时间：全天营业');
    const tabTexts = Array.from(container.querySelectorAll('.category-tab')).map((element) =>
      element.textContent?.replace(/\s+/g, ''),
    );
    expect(tabTexts).toEqual(['全部', '新鲜水果2', '乳品2']);
    expect(productNames()[0]).toBe('农夫山泉 550ml');
    const cover = container.querySelector<HTMLImageElement>('.product-card__cover');
    expect(cover?.getAttribute('src')).toContain('/api/v1/uploads/products/all-1.png');
    expect(container.querySelector('.load-more')?.textContent).toContain('加载更多');
    expect(mocks.getStorefront).toHaveBeenCalledWith('store-1', {
      categoryId: undefined,
      keyword: undefined,
      page: 1,
      pageSize: 10,
    });

    await click(findCategoryTab('新鲜水果'));
    await waitFor(() => productNames().length === 2);
    expect(productNames()).toEqual(['烟台红富士苹果', '本地草莓']);
    expect(mocks.getStorefront).toHaveBeenLastCalledWith('store-1', {
      categoryId: 'fruit',
      keyword: undefined,
      page: 1,
      pageSize: 10,
    });

    await click(findCategoryTab('全部'));
    await waitFor(() => productNames().length === 10);
    await click(container.querySelector('.load-more'));
    await waitFor(() => productNames().length === 12);
    expect(mocks.getStorefront).toHaveBeenLastCalledWith('store-1', {
      categoryId: undefined,
      keyword: undefined,
      page: 2,
      pageSize: 10,
    });
    expect(container.querySelector('.load-more')).toBeNull();
    expect(container.querySelector('.list-footer')?.textContent).toContain(
      '已显示全部 12 件商品',
    );

    const searchInput = container.querySelector<HTMLInputElement>('.search-input');
    expect(searchInput).toBeTruthy();
    await typeInto(searchInput!, '100%');
    await click(container.querySelector('.search-btn'));
    await waitFor(() => productNames().length === 1);
    expect(productNames()).toEqual(['100%纯牛奶']);
    expect(mocks.getStorefront).toHaveBeenLastCalledWith('store-1', {
      categoryId: undefined,
      keyword: '100%',
      page: 1,
      pageSize: 10,
    });

    await click(container.querySelector('.search-clear'));
    await waitFor(() => productNames().length === 10);
    expect(container.querySelector<HTMLInputElement>('.search-input')?.value).toBe('');

    await typeInto(container.querySelector<HTMLInputElement>('.search-input')!, '不存在的商品xyz');
    await click(container.querySelector('.search-btn'));
    await waitFor(() => container.querySelector('.empty')?.textContent?.includes('没有找到相关商品'));
    expect(productNames()).toEqual([]);

    await click(container.querySelector('.search-clear'));
    await waitFor(() => productNames().length === 10);
    await click(findCategoryTab('乳品'));
    await waitFor(() => productNames().includes('100%纯牛奶'));
    await typeInto(container.querySelector<HTMLInputElement>('.search-input')!, '牛奶');
    await click(container.querySelector('.search-btn'));
    await waitFor(() => {
      const names = productNames();
      return names.length === 2 && names.includes('100%纯牛奶') && names.includes('1000ml家庭装牛奶');
    });
    expect(mocks.getStorefront).toHaveBeenLastCalledWith('store-1', {
      categoryId: 'dairy',
      keyword: '牛奶',
      page: 1,
      pageSize: 10,
    });
  });

  it('shows business hours and blocks adding items when the store is closed', async () => {
    const closedStore = {
      ...store,
      openTime: '08:00',
      closeTime: '22:00',
      effectiveOpen: false,
    };
    mocks.listStores.mockResolvedValue([closedStore]);
    mocks.getStorefront.mockImplementation(async (_storeId: string) => ({
      ...pageResult(allProducts.slice(0, 10), 1, 10, allProducts.length),
      store: closedStore,
      pagination: {
        page: 1,
        pageSize: 10,
        total: allProducts.length,
        totalPages: 2,
        hasMore: true,
      },
    }));
    await act(async () => {
      root.render(<Index />);
    });
    await waitFor(() => productNames().length === 10);

    expect(container.textContent).toContain('营业时间：08:00–22:00');
    expect(container.querySelector('.tag')?.textContent).toContain('休息中');
    const addButton = container.querySelector('.sku-row .btn');
    expect(addButton?.className).toContain('btn--disabled');
    await click(addButton);
    expect(mocks.showToast).toHaveBeenCalledWith({ title: '门店休息中', icon: 'none' });
    expect(mocks.addToCart).not.toHaveBeenCalled();
  });

  it('loads the next page through the reach-bottom hook and handles request errors', async () => {
    await act(async () => {
      root.render(<Index />);
    });
    await waitFor(() => productNames().length === 10);
    expect(mocks.reachBottomRef.current).toBeTypeOf('function');

    await act(async () => {
      mocks.reachBottomRef.current?.();
    });
    await waitFor(() => productNames().length === 12);
    expect(mocks.getStorefront).toHaveBeenLastCalledWith('store-1', {
      categoryId: undefined,
      keyword: undefined,
      page: 2,
      pageSize: 10,
    });

    mocks.getStorefront.mockRejectedValueOnce(new Error('网络异常，请稍后重试'));
    await click(findCategoryTab('新鲜水果'));
    await waitFor(() => container.querySelector('.error')?.textContent?.includes('网络异常'));
    expect(productNames()).toEqual([]);
    expect(container.querySelector('.list-footer')).toBeNull();
  });
});
