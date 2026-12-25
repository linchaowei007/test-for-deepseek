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

describe('adminApi category endpoints', () => {
  it('lists, creates, updates and deletes categories', async () => {
    const category = {
      id: 'cat-1',
      name: '水果',
      sortOrder: 10,
      enabled: true,
      productCount: 2,
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:00.000Z',
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      let data: unknown = category;
      if (url.endsWith('/admin/categories') && !init?.method) {
        data = [category];
      } else if (url.endsWith('/admin/categories') && init?.method === 'POST') {
        data = category;
      } else if (url.endsWith('/admin/categories/cat-1') && init?.method === 'PATCH') {
        data = { ...category, name: '新鲜水果', enabled: false };
      } else if (url.endsWith('/admin/categories/cat-1') && init?.method === 'DELETE') {
        data = { id: 'cat-1', name: '新鲜水果', uncategorizedProductCount: 1 };
      }
      return new Response(JSON.stringify({ code: 'OK', message: 'ok', data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.listCategories()).resolves.toEqual([category]);
    await expect(
      adminApi.createCategory({ name: '水果', sortOrder: 10, enabled: true }),
    ).resolves.toEqual(category);
    await expect(
      adminApi.updateCategory('cat-1', { name: '新鲜水果', enabled: false }),
    ).resolves.toMatchObject({ name: '新鲜水果', enabled: false });
    await expect(adminApi.deleteCategory('cat-1')).resolves.toEqual({
      id: 'cat-1',
      name: '新鲜水果',
      uncategorizedProductCount: 1,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/categories',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: '水果', sortOrder: 10, enabled: true }) }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/categories/cat-1',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: '新鲜水果', enabled: false }) }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/categories/cat-1',
      expect.objectContaining({ method: 'DELETE' }),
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

describe('adminApi picking slip print endpoint', () => {
  it('posts to the picking slip print endpoint and returns the print result', async () => {
    const printResult = {
      order: {
        id: 'order-1',
        orderNo: '202612250001',
        status: 'PICKING',
        pickingSlipPrintedAt: '2026-12-25T04:00:00.000Z',
        pickingSlipReprintCount: 0,
      },
      slip: {
        storeName: '本地超市演示店',
        orderNo: '202612250001',
        items: [],
      },
      print: {
        provider: 'CLOUD_PRINT_MOCK',
        jobId: 'mock-print-202612250001-1',
        printedAt: '2026-12-25T04:00:00.000Z',
        isReprint: false,
        printCount: 1,
        reprintCount: 0,
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'OK', message: 'ok', data: printResult }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.printPickingSlip('order-1')).resolves.toEqual(printResult);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/admin/orders/order-1/picking-slip/print',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      }),
    );
  });
});
