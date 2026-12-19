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
