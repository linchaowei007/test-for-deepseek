import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TencentMapService } from './tencent-map.service';

const originalMock = process.env.TENCENT_MAP_MOCK;
const originalKey = process.env.TENCENT_MAP_KEY;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('TencentMapService (real API path)', () => {
  beforeEach(() => {
    process.env.TENCENT_MAP_MOCK = 'false';
    process.env.TENCENT_MAP_KEY = 'test-map-key';
  });

  afterEach(() => {
    if (originalMock === undefined) {
      delete process.env.TENCENT_MAP_MOCK;
    } else {
      process.env.TENCENT_MAP_MOCK = originalMock;
    }
    if (originalKey === undefined) {
      delete process.env.TENCENT_MAP_KEY;
    } else {
      process.env.TENCENT_MAP_KEY = originalKey;
    }
    vi.unstubAllGlobals();
  });

  it('parses a successful Tencent geocoder response and calls the expected endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        status: 0,
        result: {
          address: '广东省深圳市南山区科技园路1号',
          address_component: {
            province: '广东省',
            city: '深圳市',
            district: '南山区',
            street: '科技园路',
            street_number: '1号',
          },
          formatted_addresses: { recommend: '腾讯滨海大厦' },
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const service = new TencentMapService();
    const result = await service.reverseGeocode(22.54, 113.95);

    expect(result).toEqual({
      province: '广东省',
      city: '深圳市',
      district: '南山区',
      detail: '科技园路1号',
      formattedAddress: '广东省深圳市南山区科技园路1号',
      latitude: 22.54,
      longitude: 113.95,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://apis.map.qq.com/ws/geocoder/v1/?location=22.54%2C113.95&key=test-map-key&get_poi=0',
    );
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('falls back to the recommended address when street details are absent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          status: 0,
          result: {
            address: '广东省深圳市南山区科技园',
            address_component: {
              province: '广东省',
              city: '深圳市',
              district: '南山区',
            },
            formatted_addresses: { recommend: '腾讯滨海大厦' },
          },
        }),
      ),
    );

    const result = await new TencentMapService().reverseGeocode(22.54, 113.95);

    expect(result.detail).toBe('腾讯滨海大厦');
    expect(result.formattedAddress).toBe('广东省深圳市南山区腾讯滨海大厦');
  });

  it('falls back to the formatted address when the component data is empty', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          status: 0,
          result: {
            address: '深圳市南山区腾讯滨海大厦',
            address_component: {},
            formatted_addresses: { recommend: '腾讯滨海大厦' },
          },
        }),
      ),
    );

    const result = await new TencentMapService().reverseGeocode(22.54, 113.95);

    expect(result).toMatchObject({
      province: '',
      city: '',
      district: '',
      detail: '腾讯滨海大厦',
      formattedAddress: '腾讯滨海大厦',
    });
  });

  it('throws a 502 AppError when Tencent returns a business error status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ status: 311, message: 'key格式错误' })),
    );

    await expect(new TencentMapService().reverseGeocode(22.54, 113.95)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      httpStatus: 502,
      message: '逆地址解析失败：key格式错误',
    });
  });

  it('throws a 502 AppError when the HTTP response is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('upstream unavailable', { status: 503 })),
    );

    await expect(new TencentMapService().reverseGeocode(22.54, 113.95)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      httpStatus: 502,
      message: '腾讯位置服务请求失败（503）',
    });
  });

  it('throws a 502 AppError when the request fails or times out', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('The operation was aborted')));

    await expect(new TencentMapService().reverseGeocode(22.54, 113.95)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      httpStatus: 502,
      message: '腾讯位置服务请求失败',
    });
  });

  it('throws a 502 AppError when the response body is not valid JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('not-json', { status: 200 })),
    );

    await expect(new TencentMapService().reverseGeocode(22.54, 113.95)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      httpStatus: 502,
    });
  });

  it('uses the mock result without fetching when the API key is missing', async () => {
    delete process.env.TENCENT_MAP_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await new TencentMapService().reverseGeocode(39.9097, 116.3975);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.formattedAddress).toBe('北京市东城区演示路 2 号');
  });
});
