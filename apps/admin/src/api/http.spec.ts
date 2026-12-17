import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_TOKEN_KEY, ADMIN_UNAUTHORIZED_EVENT } from '../auth';
import { request } from './http';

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

let storage: Storage;
let fakeWindow: EventTarget;

beforeEach(() => {
  storage = createStorage();
  fakeWindow = new EventTarget();
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', fakeWindow);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('request', () => {
  it('calls the API prefix with the stored admin token and returns the envelope', async () => {
    storage.setItem(ADMIN_TOKEN_KEY, 'issued-admin-token');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'OK', message: 'ok', data: { status: 'ok' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await request<{ status: string }>('/health');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/health',
      expect.objectContaining({
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer issued-admin-token',
        }),
      }),
    );
    expect(result).toEqual({ code: 'OK', message: 'ok', data: { status: 'ok' } });
  });

  it('does not attach an authorization header when no admin token is stored', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'OK', message: 'ok', data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await request('/admin/stores');

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.headers).not.toHaveProperty('Authorization');
  });

  it('sends unauthenticated login requests without token and does not redirect on 401', async () => {
    storage.setItem(ADMIN_TOKEN_KEY, 'stale-token');
    const dispatchSpy = vi.spyOn(fakeWindow, 'dispatchEvent');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'UNAUTHORIZED', message: '用户名或密码错误', data: null }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      request('/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'admin', password: 'wrong' }),
        auth: false,
      }),
    ).rejects.toThrow('用户名或密码错误');

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(init).not.toHaveProperty('auth');
    expect(storage.getItem(ADMIN_TOKEN_KEY)).toBe('stale-token');
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('clears the token and emits an unauthorized event on 401', async () => {
    storage.setItem(ADMIN_TOKEN_KEY, 'expired-admin-token');
    const dispatchSpy = vi.spyOn(fakeWindow, 'dispatchEvent');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ code: 'UNAUTHORIZED', message: '登录态无效或已过期', data: null }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(request('/admin/stores')).rejects.toThrow('登录态无效或已过期');

    expect(storage.getItem(ADMIN_TOKEN_KEY)).toBeNull();
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    const event = dispatchSpy.mock.calls[0]?.[0] as Event;
    expect(event.type).toBe(ADMIN_UNAUTHORIZED_EVENT);
  });

  it('throws the server error message and keeps the token for non-401 errors', async () => {
    storage.setItem(ADMIN_TOKEN_KEY, 'valid-admin-token');
    const dispatchSpy = vi.spyOn(fakeWindow, 'dispatchEvent');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 'VALIDATION_ERROR', message: '库存不足', data: null }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await expect(request('/health')).rejects.toThrow('库存不足');
    expect(storage.getItem(ADMIN_TOKEN_KEY)).toBe('valid-admin-token');
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('falls back to status text when the error body is empty', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })));

    await expect(request('/health')).rejects.toThrow('Request failed with status 500');
  });
});
