import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@supermarket/shared';
import { CosStorageDriver } from './cos-storage.driver';
import { decodeImageUpload, detectImageType, MAX_IMAGE_BYTES } from './image-upload';
import { LocalStorageDriver } from './local-storage.driver';
import { StorageService } from './storage.service';
import { UploadsController } from './uploads.controller';

function pngBuffer(extra = 'png'): Buffer {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(extra),
  ]);
}

function jpegBuffer(): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jpeg')]);
}

function webpBuffer(): Buffer {
  return Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    Buffer.from([0x10, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP', 'ascii'),
    Buffer.from('VP8 '),
  ]);
}

describe('image upload validation', () => {
  it('detects JPEG, PNG and WebP by magic bytes', () => {
    expect(detectImageType(jpegBuffer())).toEqual({ ext: 'jpg', contentType: 'image/jpeg' });
    expect(detectImageType(pngBuffer())).toEqual({ ext: 'png', contentType: 'image/png' });
    expect(detectImageType(webpBuffer())).toEqual({ ext: 'webp', contentType: 'image/webp' });
  });

  it('accepts base64 and data URL payloads', () => {
    const raw = decodeImageUpload(pngBuffer().toString('base64'));
    const dataUrl = decodeImageUpload(`data:image/png;base64,${pngBuffer().toString('base64')}`);
    expect(raw.ext).toBe('png');
    expect(dataUrl.ext).toBe('png');
    expect(dataUrl.data.equals(raw.data)).toBe(true);
  });

  it('rejects non-image content and unsupported formats', () => {
    expect(() => decodeImageUpload(Buffer.from('hello world').toString('base64'))).toThrowError(
      AppError,
    );
    const gif = Buffer.concat([Buffer.from('GIF89a', 'ascii'), Buffer.alloc(8)]);
    expect(() => decodeImageUpload(gif.toString('base64'))).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR', message: '仅支持 JPEG、PNG、WebP 图片' }),
    );
  });

  it('rejects invalid base64 and images larger than 2MB', () => {
    expect(() => decodeImageUpload('')).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
    expect(() => decodeImageUpload('not base64 !!!')).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );

    const oversized = Buffer.alloc(MAX_IMAGE_BYTES + 1);
    jpegBuffer().copy(oversized);
    expect(() => decodeImageUpload(oversized.toString('base64'))).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR', message: '图片大小不能超过 2MB' }),
    );
  });
});

describe('LocalStorageDriver', () => {
  let dir = '';
  let driver: LocalStorageDriver;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'supermarket-storage-'));
    driver = new LocalStorageDriver(dir);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('stores, reads, checks and deletes objects inside the base directory', async () => {
    const data = pngBuffer('stored');
    await driver.put('products/a.png', data, 'image/png');

    expect(await driver.exists('products/a.png')).toBe(true);
    const stored = await driver.get('products/a.png');
    expect(stored?.contentType).toBe('image/png');
    expect(stored?.data.equals(data)).toBe(true);
    expect(driver.getPublicUrl('products/a.png')).toBe('/api/v1/uploads/products/a.png');

    await driver.delete('products/a.png');
    expect(await driver.exists('products/a.png')).toBe(false);
    expect(await driver.get('products/a.png')).toBeNull();
  });

  it('blocks path traversal and absolute object keys', async () => {
    const traversalKeys = [
      '../secret.txt',
      '../../package.json',
      'products/../../secret.txt',
      'products/..',
      '/etc/passwd',
      'products\\..\\secret.txt',
      'products//a.png',
    ];
    for (const key of traversalKeys) {
      await expect(driver.get(key)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      await expect(driver.put(key, Buffer.from('x'), 'image/png')).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
      await expect(driver.exists(key)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      await expect(driver.delete(key)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });

  it('serves only validated image paths via the uploads controller', async () => {
    const service = new StorageService(driver);
    const controller = new UploadsController(service);
    const data = pngBuffer('served');
    await service.put('products/served.png', data, 'image/png');

    const headers = new Map<string, string>();
    const sent: { data: Buffer | null } = { data: null };
    const response = {
      setHeader: (name: string, value: string) => headers.set(name, value),
      send: (body: Buffer) => {
        sent.data = body;
      },
    } as unknown as Response;

    await controller.getUpload('products', 'served.png', response);
    expect(sent.data?.equals(data)).toBe(true);
    expect(headers.get('Content-Type')).toBe('image/png');
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');

    await expect(controller.getUpload('products', '..', response)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      controller.getUpload('..', 'package.json', response),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('CosStorageDriver', () => {
  it('builds signed COS requests and resolves public URLs', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (init.method === 'GET') {
        return new Response(new Uint8Array(pngBuffer('cos')), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      return new Response(null, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const driver = new CosStorageDriver({
        secretId: 'test-secret-id',
        secretKey: 'test-secret-key',
        bucket: 'demo-bucket-1250000000',
        region: 'ap-shanghai',
        publicBaseUrl: 'https://cdn.example.com',
      });
      await driver.put('products/a.png', pngBuffer('cos'), 'image/png');
      const stored = await driver.get('products/a.png');

      expect(calls[0]?.url).toBe(
        'https://demo-bucket-1250000000.cos.ap-shanghai.myqcloud.com/products/a.png',
      );
      const authorization = (calls[0]?.init.headers as Record<string, string>).Authorization;
      expect(authorization).toContain('q-sign-algorithm=sha1');
      expect(authorization).toContain('q-ak=test-secret-id');
      expect(authorization).toContain('q-header-list=host');
      expect(stored?.data.equals(pngBuffer('cos'))).toBe(true);
      expect(driver.getPublicUrl('products/a.png')).toBe('https://cdn.example.com/products/a.png');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
