import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { AppError, ErrorCode } from '@supermarket/shared';
import { assertSafeObjectKey, contentTypeForObjectKey } from './object-key';
import type { StorageDriver, StoredObjectData } from './storage.types';

export function resolveLocalUploadDir(): string {
  const configured = process.env.STORAGE_LOCAL_DIR?.trim();
  if (configured) {
    return resolve(configured);
  }
  return resolve(__dirname, '../../../var/uploads');
}

export class LocalStorageDriver implements StorageDriver {
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = resolve(baseDir ?? resolveLocalUploadDir());
  }

  private resolveObjectPath(objectKey: string): string {
    assertSafeObjectKey(objectKey);
    const target = resolve(this.baseDir, objectKey);
    const relativePath = relative(this.baseDir, target);
    if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '非法的对象键', 400);
    }
    return target;
  }

  async put(objectKey: string, data: Buffer, _contentType: string): Promise<void> {
    const target = this.resolveObjectPath(objectKey);
    await mkdir(dirname(target), { recursive: true });
    const tempPath = `${target}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tempPath, data);
    await rename(tempPath, target);
  }

  async get(objectKey: string): Promise<StoredObjectData | null> {
    const target = this.resolveObjectPath(objectKey);
    try {
      const data = await readFile(target);
      return { data, contentType: contentTypeForObjectKey(objectKey) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async exists(objectKey: string): Promise<boolean> {
    const target = this.resolveObjectPath(objectKey);
    try {
      const stats = await stat(target);
      return stats.isFile();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return false;
      }
      throw error;
    }
  }

  async delete(objectKey: string): Promise<void> {
    const target = this.resolveObjectPath(objectKey);
    await rm(target, { force: true });
  }

  getPublicUrl(objectKey: string): string {
    assertSafeObjectKey(objectKey);
    const encoded = objectKey.split('/').map((segment) => encodeURIComponent(segment)).join('/');
    return `/api/v1/uploads/${encoded}`;
  }
}
