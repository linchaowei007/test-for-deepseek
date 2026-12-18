import { createHash, createHmac } from 'node:crypto';
import { AppError, ErrorCode } from '@supermarket/shared';
import { assertSafeObjectKey, contentTypeForObjectKey } from './object-key';
import type { StorageDriver, StoredObjectData } from './storage.types';

const COS_REQUEST_TIMEOUT_MS = 10_000;
const SIGNATURE_VALID_SECONDS = 600;

export interface CosStorageConfig {
  secretId: string;
  secretKey: string;
  bucket: string;
  region: string;
  publicBaseUrl: string;
}

function loadCosConfig(): CosStorageConfig {
  const secretId = process.env.COS_SECRET_ID?.trim() ?? '';
  const secretKey = process.env.COS_SECRET_KEY?.trim() ?? '';
  const bucket = process.env.COS_BUCKET?.trim() ?? '';
  const region = process.env.COS_REGION?.trim() ?? '';
  if (!secretId || !secretKey || !bucket || !region) {
    throw new Error(
      'STORAGE_DRIVER=cos 需要配置 COS_SECRET_ID、COS_SECRET_KEY、COS_BUCKET、COS_REGION',
    );
  }
  const publicBaseUrl = (
    process.env.COS_PUBLIC_BASE_URL?.trim() || `https://${bucket}.cos.${region}.myqcloud.com`
  ).replace(/\/+$/, '');
  return { secretId, secretKey, bucket, region, publicBaseUrl };
}

export class CosStorageDriver implements StorageDriver {
  private readonly config: CosStorageConfig;

  constructor(config: CosStorageConfig = loadCosConfig()) {
    this.config = config;
  }

  private resolveTarget(objectKey: string): { url: string; pathname: string; host: string } {
    assertSafeObjectKey(objectKey);
    const host = `${this.config.bucket}.cos.${this.config.region}.myqcloud.com`;
    const pathname = `/${objectKey
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/')}`;
    return { url: `https://${host}${pathname}`, pathname, host };
  }

  private buildAuthorization(method: string, pathname: string, host: string): string {
    const now = Math.floor(Date.now() / 1000);
    const keyTime = `${now - 60};${now + SIGNATURE_VALID_SECONDS}`;
    const signKey = createHmac('sha1', this.config.secretKey).update(keyTime).digest('hex');
    const headerString = `host=${encodeURIComponent(host)}`;
    const httpString = `${method.toLowerCase()}\n${pathname}\n\n${headerString}\n`;
    const httpStringHash = createHash('sha1').update(httpString).digest('hex');
    const stringToSign = `sha1\n${keyTime}\n${httpStringHash}\n`;
    const signature = createHmac('sha1', signKey).update(stringToSign).digest('hex');
    return [
      'q-sign-algorithm=sha1',
      `q-ak=${this.config.secretId}`,
      `q-sign-time=${keyTime}`,
      `q-key-time=${keyTime}`,
      'q-url-param-list=',
      'q-header-list=host',
      `q-signature=${signature}`,
    ].join('&');
  }

  private async request(
    method: 'GET' | 'PUT' | 'DELETE' | 'HEAD',
    objectKey: string,
    init?: { body?: Buffer; contentType?: string },
  ): Promise<Response | null> {
    const { url, pathname, host } = this.resolveTarget(objectKey);
    const headers: Record<string, string> = {
      Authorization: this.buildAuthorization(method, pathname, host),
    };
    if (init?.contentType) {
      headers['Content-Type'] = init.contentType;
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        ...(init?.body ? { body: new Uint8Array(init.body) } : {}),
        signal: AbortSignal.timeout(COS_REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new AppError(ErrorCode.INTERNAL_ERROR, '对象存储请求失败', 502);
    }
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        `对象存储请求失败（${response.status}）`,
        502,
      );
    }
    return response;
  }

  async put(objectKey: string, data: Buffer, contentType: string): Promise<void> {
    await this.request('PUT', objectKey, { body: data, contentType });
  }

  async get(objectKey: string): Promise<StoredObjectData | null> {
    const response = await this.request('GET', objectKey);
    if (!response) {
      return null;
    }
    const data = Buffer.from(await response.arrayBuffer());
    const headerContentType = response.headers.get('content-type')?.split(';')[0]?.trim();
    return {
      data,
      contentType:
        headerContentType && headerContentType.startsWith('image/')
          ? headerContentType
          : contentTypeForObjectKey(objectKey),
    };
  }

  async exists(objectKey: string): Promise<boolean> {
    return (await this.request('HEAD', objectKey)) !== null;
  }

  async delete(objectKey: string): Promise<void> {
    await this.request('DELETE', objectKey);
  }

  getPublicUrl(objectKey: string): string {
    assertSafeObjectKey(objectKey);
    const encoded = objectKey.split('/').map((segment) => encodeURIComponent(segment)).join('/');
    return `${this.config.publicBaseUrl}/${encoded}`;
  }
}
