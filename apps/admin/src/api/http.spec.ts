import { afterEach, describe, expect, it, vi } from 'vitest';
import { request } from './http';

describe('request', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls the API prefix with admin auth and returns the response envelope', async () => {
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
          Authorization: 'Bearer dev-admin-token',
        }),
      }),
    );
    expect(result).toEqual({ code: 'OK', message: 'ok', data: { status: 'ok' } });
  });

  it('throws the server error message when the response is not ok', async () => {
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
  });

  it('falls back to status text when the error body is empty', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })));

    await expect(request('/health')).rejects.toThrow('Request failed with status 500');
  });
});
