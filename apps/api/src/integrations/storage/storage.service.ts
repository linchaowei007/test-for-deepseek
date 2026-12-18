import { Inject, Injectable } from '@nestjs/common';
import { CosStorageDriver } from './cos-storage.driver';
import { LocalStorageDriver } from './local-storage.driver';
import type { StorageDriver, StoredObjectData } from './storage.types';

export const STORAGE_DRIVER = Symbol('STORAGE_DRIVER');

export function createStorageDriverFromEnv(): StorageDriver {
  const driverName = (process.env.STORAGE_DRIVER ?? 'local').trim().toLowerCase();
  if (driverName === '' || driverName === 'local') {
    return new LocalStorageDriver();
  }
  if (driverName === 'cos') {
    return new CosStorageDriver();
  }
  throw new Error(`Unsupported STORAGE_DRIVER: ${driverName}`);
}

@Injectable()
export class StorageService {
  constructor(@Inject(STORAGE_DRIVER) private readonly driver: StorageDriver) {}

  put(objectKey: string, data: Buffer, contentType: string): Promise<void> {
    return this.driver.put(objectKey, data, contentType);
  }

  get(objectKey: string): Promise<StoredObjectData | null> {
    return this.driver.get(objectKey);
  }

  exists(objectKey: string): Promise<boolean> {
    return this.driver.exists(objectKey);
  }

  delete(objectKey: string): Promise<void> {
    return this.driver.delete(objectKey);
  }

  getPublicUrl(objectKey: string): string {
    return this.driver.getPublicUrl(objectKey);
  }
}
