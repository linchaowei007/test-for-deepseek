// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import CheckoutPage from './index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  navigateTo: vi.fn(),
  redirectTo: vi.fn(),
  showToast: vi.fn(),
  showModal: vi.fn(),
  getStorageSync: vi.fn(() => ''),
  removeStorageSync: vi.fn(),
  getDefaultStore: vi.fn(),
  quoteCart: vi.fn(),
  listMyCoupons: vi.fn(),
  listAddresses: vi.fn(),
  createOrder: vi.fn(),
  mockPay: vi.fn(),
  getCart: vi.fn(),
  clearCart: vi.fn(),
}));

vi.mock('@tarojs/taro', async () => {
  const React = await import('react');
  return {
    default: {
      navigateTo: mocks.navigateTo,
      redirectTo: mocks.redirectTo,
      showToast: mocks.showToast,
      showModal: mocks.showModal,
      getStorageSync: mocks.getStorageSync,
      removeStorageSync: mocks.removeStorageSync,
      reLaunch: vi.fn(),
    },
    useDidShow: (callback: () => void) => {
      React.useEffect(() => {
        callback();
      }, []);
    },
  };
});

vi.mock('@tarojs/components', async () => {
  const React = await import('react');
  type BasicProps = {
    children?: React.ReactNode;
    className?: string;
    onClick?: () => void;
    value?: string;
    onInput?: (event: { detail: { value: string } }) => void;
  };
  const View = ({ children, className, onClick }: BasicProps) =>
    React.createElement('div', { className, onClick }, children);
  const Text = ({ children, className }: BasicProps) =>
    React.createElement('span', { className }, children);
  const Image = ({ className, src }: { className?: string; src?: string }) =>
    React.createElement('img', { className, src, alt: '' });
  const Textarea = ({ className, value, onInput }: BasicProps) =>
    React.createElement('textarea', {
      className,
      value: value ?? '',
      onChange: (event: { target: { value: string } }) =>
        onInput?.({ detail: { value: event.target.value } }),
    });
  return { View, Text, Image, Textarea };
});

vi.mock('../../api/http', () => ({
  getErrorMessage: (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback,
  resolveAssetUrl: (url: string | null | undefined) => url ?? '',
}));

vi.mock('../../api/shop', () => ({
  getDefaultStore: mocks.getDefaultStore,
  quoteCart: mocks.quoteCart,
  listMyCoupons: mocks.listMyCoupons,
  listAddresses: mocks.listAddresses,
  createOrder: mocks.createOrder,
  mockPay: mocks.mockPay,
}));

vi.mock('../../cart', () => ({
  getCart: mocks.getCart,
  clearCart: mocks.clearCart,
}));

vi.mock('./index.scss', () => ({}));

const openStore = {
  id: 'store-1',
  name: '本地超市演示店',
  address: '演示路 1 号',
  latitude: 39.9087,
  longitude: 116.3975,
  deliveryRadiusKm: 3,
  isOpen: true,
  openTime: '08:00',
  closeTime: '22:00',
  effectiveOpen: true,
};

const cartItems = [
  {
    skuId: 'sku-1',
    productName: '农夫山泉 550ml',
    skuName: '550ml/瓶',
    unitPriceCents: 200,
    quantity: 1,
    pricingMode: 'PIECE' as const,
  },
];

const address = {
  id: 'address-1',
  customerId: 'customer-1',
  receiverName: '张三',
  receiverPhone: '13800138000',
  province: '北京市',
  city: '北京市',
  district: '东城区',
  detail: '演示路 2 号',
  fullAddress: '北京市东城区演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
  isDefault: true,
  createdAt: '2026-12-23T00:00:00.000Z',
  updatedAt: '2026-12-23T00:00:00.000Z',
};

const quote = {
  storeId: 'store-1',
  lines: [
    {
      skuId: 'sku-1',
      productName: '农夫山泉 550ml',
      skuName: '550ml/瓶',
      productImageUrl: null,
      unitPriceCents: 200,
      pricingMode: 'PIECE' as const,
      estimatedWeightGrams: null,
      quantity: 1,
      subtotalCents: 200,
    },
  ],
  totalCents: 200,
  discountCents: 0,
  payableCents: 200,
  coupon: null,
};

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
  mocks.getStorageSync.mockReturnValue('');
  mocks.showModal.mockResolvedValue({ confirm: false });
  mocks.redirectTo.mockResolvedValue(undefined);
  mocks.getCart.mockReturnValue(cartItems);
  mocks.getDefaultStore.mockResolvedValue(openStore);
  mocks.quoteCart.mockResolvedValue(quote);
  mocks.listMyCoupons.mockResolvedValue([]);
  mocks.listAddresses.mockResolvedValue([address]);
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

async function click(element: Element | null): Promise<void> {
  expect(element).toBeTruthy();
  await act(async () => {
    element!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await flush();
}

describe('checkout store closure handling', () => {
  it('shows a closure notice and blocks submission when the store is closed', async () => {
    mocks.getDefaultStore.mockResolvedValue({ ...openStore, effectiveOpen: false });
    await act(async () => {
      root.render(<CheckoutPage />);
    });
    await waitFor(() => container.querySelector('.checkout-notice'));
    await waitFor(() => container.textContent?.includes('商品清单'));

    const notice = container.querySelector('.checkout-notice');
    expect(notice?.textContent).toContain('门店已打烊');
    expect(notice?.textContent).toContain('08:00–22:00');
    const submitButton = container.querySelector('.bottom-bar .btn');
    expect(submitButton?.className).toContain('btn--disabled');
    expect(submitButton?.textContent).toContain('门店已打烊');

    await click(submitButton);
    expect(mocks.showToast).toHaveBeenCalledWith({
      title: '门店已打烊，暂无法下单',
      icon: 'none',
    });
    expect(mocks.createOrder).not.toHaveBeenCalled();
  });

  it('keeps the submit flow available when the store is open', async () => {
    mocks.createOrder.mockResolvedValue({
      id: 'order-1',
      orderNo: 'ORDER-1',
      totalCents: 200,
      discountCents: 0,
    });
    await act(async () => {
      root.render(<CheckoutPage />);
    });
    await waitFor(() => container.textContent?.includes('商品清单'));

    expect(container.querySelector('.checkout-notice')).toBeNull();
    const submitButton = container.querySelector('.bottom-bar .btn');
    expect(submitButton?.className).not.toContain('btn--disabled');
    expect(submitButton?.textContent).toContain('提交订单并模拟支付');

    await click(submitButton);
    await waitFor(() => mocks.createOrder.mock.calls.length > 0);
    expect(mocks.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ storeId: 'store-1', addressId: 'address-1' }),
      expect.any(String),
    );
    expect(mocks.clearCart).toHaveBeenCalled();
    await waitFor(() => mocks.redirectTo.mock.calls.length > 0);
    expect(mocks.redirectTo).toHaveBeenCalledWith({
      url: '/pages/order-detail/index?id=order-1',
    });
  });
});
