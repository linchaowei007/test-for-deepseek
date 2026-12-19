import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApi } from './admin';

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
  vi.stubGlobal('localStorage', createStorage());
  vi.stubGlobal('window', new EventTarget());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('adminApi.discardImages', () => {
  it('sends uploaded object keys to the discard endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'OK',
          message: 'ok',
          data: { deleted: ['products/a.png'], retained: [] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await adminApi.discardImages(['products/a.png']);

    expect(result).toEqual({ deleted: ['products/a.png'], retained: [] });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/uploads/images',
      expect.objectContaining({
        method: 'DELETE',
        body: JSON.stringify({ objectKeys: ['products/a.png'] }),
      }),
    );
  });
});

describe('adminApi.getRefund', () => {
  it('loads refund detail with evidence image urls', async () => {
    const refund = {
      id: 'refund-1',
      refundNo: 'RF1',
      orderId: 'order-1',
      orderItemId: null,
      customerId: 'customer-1',
      type: 'AFTER_SALE',
      status: 'PENDING',
      amountCents: 100,
      reason: '破损',
      fromStatus: 'DELIVERING',
      providerRefundNo: null,
      evidenceImages: [
        { id: 'img-1', objectKey: 'refunds/a.png', url: '/api/v1/uploads/refunds/a.png', sortOrder: 0 },
      ],
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
      processedAt: null,
      order: {
        id: 'order-1',
        orderNo: 'ORDER1',
        status: 'DELIVERING',
        totalCents: 200,
        discountCents: 0,
        customerId: 'customer-1',
        receiverName: '张三',
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'OK', message: 'ok', data: refund }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await adminApi.getRefund('refund-1');

    expect(result.evidenceImages[0]?.url).toBe('/api/v1/uploads/refunds/a.png');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/refunds/refund-1',
      expect.objectContaining({ headers: expect.objectContaining({ 'Content-Type': 'application/json' }) }),
    );
  });
});
