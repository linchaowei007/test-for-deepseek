// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { OrderDetail } from '../../api/types';
import OrderDetailPage from './index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  getOrder: vi.fn(),
  showToast: vi.fn(),
  showModal: vi.fn(),
  redirectTo: vi.fn(),
  reLaunch: vi.fn(),
  previewImage: vi.fn(),
}));

vi.mock('@tarojs/taro', async () => {
  const React = await import('react');
  return {
    default: {
      showToast: mocks.showToast,
      showModal: mocks.showModal,
      redirectTo: mocks.redirectTo,
      reLaunch: mocks.reLaunch,
      previewImage: mocks.previewImage,
      getFileSystemManager: () => ({ readFile: vi.fn() }),
      chooseMedia: vi.fn(),
    },
    useLoad: (callback: () => void) => {
      React.useEffect(() => {
        callback();
      }, []);
    },
    useRouter: () => ({ params: { id: 'order-1' } }),
  };
});

vi.mock('@tarojs/components', async () => {
  const React = await import('react');
  type BasicProps = {
    children?: React.ReactNode;
    className?: string;
    onClick?: () => void;
    style?: React.CSSProperties;
  };
  const View = ({ children, className, onClick, style }: BasicProps) =>
    React.createElement('div', { className, onClick, style }, children);
  const Text = ({ children, className }: BasicProps) =>
    React.createElement('span', { className }, children);
  const Image = ({ className, src }: { className?: string; src?: string }) =>
    React.createElement('img', { className, src, alt: '' });
  const Input = ({
    className,
    value,
    placeholder,
    onInput,
  }: {
    className?: string;
    value?: string;
    placeholder?: string;
    onInput?: (event: { detail: { value: string } }) => void;
  }) =>
    React.createElement('input', {
      className,
      value: value ?? '',
      placeholder,
      onChange: (event: { target: { value: string } }) => {
        onInput?.({ detail: { value: event.target.value } });
      },
    });
  return { View, Text, Image, Input };
});

vi.mock('../../api/http', () => ({
  getErrorMessage: (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback,
  resolveAssetUrl: (url: string | null | undefined) => url ?? '',
}));

vi.mock('../../api/shop', () => ({
  getOrder: mocks.getOrder,
  cancelOrder: vi.fn(),
  confirmOrderReceipt: vi.fn(),
  mockPay: vi.fn(),
  requestOrderRefund: vi.fn(),
  uploadRefundEvidenceImage: vi.fn(),
}));

vi.mock('./index.scss', () => ({}));

function makeOrder(overrides: Partial<OrderDetail> = {}): OrderDetail {
  return {
    id: 'order-1',
    orderNo: '202612250001',
    status: 'DELIVERING',
    totalCents: 1500,
    discountCents: 0,
    customerCouponId: null,
    couponTitle: null,
    createdAt: '2026-12-25T03:00:00.000Z',
    payExpireAt: '2026-12-25T03:15:00.000Z',
    items: [
      {
        id: 'item-1',
        productName: '鲜牛奶',
        skuName: '500ml',
        unitPriceCents: 750,
        quantity: 2,
        subtotalCents: 1500,
        pricingMode: 'PIECE',
      },
    ],
    receiverName: '张三',
    receiverPhone: '13800138000',
    addressDetail: '演示路 2 号',
    latitude: 39.9097,
    longitude: 116.3975,
    remark: null,
    paidAt: '2026-12-25T03:01:00.000Z',
    cancelledAt: null,
    couponThresholdCents: null,
    couponDiscountCents: null,
    statusLogs: [],
    payments: [],
    refundOrders: [],
    supplements: [],
    pickingSlipPrintedAt: '2026-12-25T03:20:00.000Z',
    pickingSlipReprintCount: 0,
    deliveryProvider: 'DELIVERY_MOCK',
    deliveryOrderId: 'mock-delivery-202612250001',
    waybillNo: 'MOCK20261225120000ABC123',
    courierName: 'Mock 骑手 01',
    courierPhone: '13800000001',
    deliveryRequestedAt: '2026-12-25T04:00:00.000Z',
    subscribeMessages: [],
    ...overrides,
  };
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

describe('OrderDetailPage delivery info', () => {
  it('shows courier and waybill information for a delivering order', async () => {
    mocks.getOrder.mockResolvedValue(makeOrder());

    await act(async () => {
      root.render(<OrderDetailPage />);
    });
    await waitFor(() => container.textContent?.includes('配送信息'));

    expect(container.textContent).toContain('Mock 骑手 01 / 13800000001');
    expect(container.textContent).toContain('运单号');
    expect(container.textContent).toContain('MOCK20261225120000ABC123');
    expect(container.textContent).toContain('同城配送（Mock）');
    expect(container.textContent).toContain('确认收货');
  });

  it('does not show delivery information before the order is shipped', async () => {
    mocks.getOrder.mockResolvedValue(
      makeOrder({
        status: 'PAID',
        pickingSlipPrintedAt: null,
        deliveryProvider: null,
        deliveryOrderId: null,
        waybillNo: null,
        courierName: null,
        courierPhone: null,
        deliveryRequestedAt: null,
      }),
    );

    await act(async () => {
      root.render(<OrderDetailPage />);
    });
    await waitFor(() => container.textContent?.includes('订单号：202612250001'));

    expect(container.textContent).not.toContain('配送信息');
    expect(container.textContent).not.toContain('运单号');
  });
});

describe('OrderDetailPage subscribe message notifications', () => {
  it('shows notification records with title, content, status and sent time', async () => {
    mocks.getOrder.mockResolvedValue(
      makeOrder({
        subscribeMessages: [
          {
            id: 'message-1',
            orderId: 'order-1',
            customerId: 'customer-1',
            template: 'PAYMENT_SUCCESS',
            templateId: 'MOCK_TPL_PAYMENT_SUCCESS',
            title: '支付成功通知',
            content: '订单 202612250001 支付成功，实付 ¥15.00。',
            page: '/pages/order-detail/index?id=order-1',
            data: {},
            status: 'SENT',
            provider: 'WECHAT_SUBSCRIBE_MOCK',
            providerMessageId: 'mock-subscribe-0123456789abcdef',
            openid: 'openid-1',
            errorMessage: null,
            idempotencyKey: 'PAYMENT_SUCCESS:order-1',
            sentAt: '2026-12-25T03:01:05.000Z',
            createdAt: '2026-12-25T03:01:00.000Z',
          },
          {
            id: 'message-2',
            orderId: 'order-1',
            customerId: 'customer-1',
            template: 'DELIVERY_SHIPPED',
            templateId: 'MOCK_TPL_DELIVERY_SHIPPED',
            title: '发货通知',
            content: '订单 202612250001 已发货，骑手 Mock 骑手 01（13800000001），运单号 MOCK20261225120000ABC123。',
            page: '/pages/order-detail/index?id=order-1',
            data: {},
            status: 'FAILED',
            provider: 'WECHAT_SUBSCRIBE_MOCK',
            providerMessageId: null,
            openid: null,
            errorMessage: '微信订阅消息服务未配置',
            idempotencyKey: 'DELIVERY_SHIPPED:order-1',
            sentAt: null,
            createdAt: '2026-12-25T04:00:05.000Z',
          },
        ],
      }),
    );

    await act(async () => {
      root.render(<OrderDetailPage />);
    });
    await waitFor(() => container.textContent?.includes('消息通知'));

    expect(container.textContent).toContain('共 2 条');
    expect(container.textContent).toContain('支付成功通知');
    expect(container.textContent).toContain('订单 202612250001 支付成功，实付 ¥15.00。');
    expect(container.textContent).toContain('已发送');
    expect(container.textContent).toContain('2026-12-25 11:01');
    expect(container.textContent).toContain('发货通知');
    expect(container.textContent).toContain('MOCK20261225120000ABC123');
    expect(container.textContent).toContain('发送失败');
    expect(container.textContent).toContain('失败原因：微信订阅消息服务未配置');
    expect(container.textContent).toContain('2026-12-25 12:00');
  });

  it('does not show the notification card when there are no records', async () => {
    mocks.getOrder.mockResolvedValue(makeOrder({ subscribeMessages: [] }));

    await act(async () => {
      root.render(<OrderDetailPage />);
    });
    await waitFor(() => container.textContent?.includes('订单号：202612250001'));

    expect(container.textContent).not.toContain('消息通知');
  });
});
