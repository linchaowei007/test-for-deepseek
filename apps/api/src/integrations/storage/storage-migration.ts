import type { PrismaClient } from '@prisma/client';
import { listLocalUploadFiles } from './local-files';
import { LocalStorageDriver } from './local-storage.driver';
import { contentTypeForObjectKey, isAllowedImageKey } from './object-key';
import type { StorageDriver } from './storage.types';

export const LOCAL_UPLOAD_URL_PREFIX = '/api/v1/uploads/';

export interface MigrateLocalUploadsOptions {
  prisma: PrismaClient;
  sourceDir: string;
  targetDriver: StorageDriver;
  dryRun?: boolean;
}

export interface MigrateLocalUploadsSummary {
  scannedLocalFiles: number;
  uploaded: number;
  skippedExisting: number;
  missingObjects: string[];
  updatedOrderItems: number;
  skippedOrderItems: number;
  dryRun: boolean;
}

export function objectKeyFromLocalUploadUrl(url: string): string | null {
  if (!url.startsWith(LOCAL_UPLOAD_URL_PREFIX)) {
    return null;
  }
  const raw = url.slice(LOCAL_UPLOAD_URL_PREFIX.length);
  if (!raw) {
    return null;
  }
  const decodedSegments: string[] = [];
  for (const segment of raw.split('/')) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0')) {
      return null;
    }
    decodedSegments.push(decoded);
  }
  const key = decodedSegments.join('/');
  return isAllowedImageKey(key) ? key : null;
}

export async function migrateLocalUploadsToDriver(
  options: MigrateLocalUploadsOptions,
): Promise<MigrateLocalUploadsSummary> {
  const { prisma, sourceDir, targetDriver, dryRun = false } = options;
  const sourceDriver = new LocalStorageDriver(sourceDir);
  const localKeys = (await listLocalUploadFiles(sourceDir)).filter(isAllowedImageKey);

  const productImages = await prisma.productImage.findMany({
    select: { objectKey: true },
  });
  const orderItems = await prisma.orderItem.findMany({
    where: { productImageUrl: { not: null } },
    select: { id: true, productImageUrl: true },
  });

  const keySet = new Set<string>(localKeys);
  for (const image of productImages) {
    if (isAllowedImageKey(image.objectKey)) {
      keySet.add(image.objectKey);
    }
  }
  const orderSnapshots: Array<{ id: string; url: string; key: string }> = [];
  for (const item of orderItems) {
    if (!item.productImageUrl) {
      continue;
    }
    const key = objectKeyFromLocalUploadUrl(item.productImageUrl);
    if (!key) {
      continue;
    }
    orderSnapshots.push({ id: item.id, url: item.productImageUrl, key });
    keySet.add(key);
  }

  const missingObjects: string[] = [];
  const available = new Map<string, boolean>();
  let uploaded = 0;
  let skippedExisting = 0;
  for (const key of [...keySet].sort()) {
    if (await targetDriver.exists(key)) {
      skippedExisting += 1;
      available.set(key, true);
      continue;
    }
    if (!(await sourceDriver.exists(key))) {
      missingObjects.push(key);
      available.set(key, false);
      continue;
    }
    if (dryRun) {
      uploaded += 1;
      available.set(key, true);
      continue;
    }
    const object = await sourceDriver.get(key);
    if (!object) {
      missingObjects.push(key);
      available.set(key, false);
      continue;
    }
    await targetDriver.put(key, object.data, contentTypeForObjectKey(key));
    uploaded += 1;
    available.set(key, true);
  }

  let updatedOrderItems = 0;
  let skippedOrderItems = 0;
  for (const snapshot of orderSnapshots) {
    if (!available.get(snapshot.key)) {
      skippedOrderItems += 1;
      continue;
    }
    const newUrl = targetDriver.getPublicUrl(snapshot.key);
    if (newUrl === snapshot.url) {
      skippedOrderItems += 1;
      continue;
    }
    if (dryRun) {
      updatedOrderItems += 1;
      continue;
    }
    const result = await prisma.orderItem.updateMany({
      where: { id: snapshot.id, productImageUrl: snapshot.url },
      data: { productImageUrl: newUrl },
    });
    if (result.count > 0) {
      updatedOrderItems += 1;
    } else {
      skippedOrderItems += 1;
    }
  }

  return {
    scannedLocalFiles: localKeys.length,
    uploaded,
    skippedExisting,
    missingObjects: missingObjects.sort(),
    updatedOrderItems,
    skippedOrderItems,
    dryRun,
  };
}
