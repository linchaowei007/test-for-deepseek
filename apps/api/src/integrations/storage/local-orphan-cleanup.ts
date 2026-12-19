import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { listLocalUploadFiles } from './local-files';
import { LocalStorageDriver } from './local-storage.driver';
import { isAllowedImageKey } from './object-key';

const DEFAULT_MIN_AGE_MS = 24 * 60 * 60 * 1000;

export interface CleanupOrphanUploadsOptions {
  prisma: PrismaClient;
  baseDir: string;
  minAgeMs?: number;
  now?: Date;
  dryRun?: boolean;
}

export interface CleanupOrphanUploadsSummary {
  scanned: number;
  deleted: string[];
  skippedReferenced: string[];
  skippedYoung: string[];
  skippedUnsafe: string[];
  dryRun: boolean;
}

export async function cleanupOrphanUploads(
  options: CleanupOrphanUploadsOptions,
): Promise<CleanupOrphanUploadsSummary> {
  const { prisma, baseDir, dryRun = false } = options;
  const minAgeMs = options.minAgeMs ?? DEFAULT_MIN_AGE_MS;
  const nowMs = (options.now ?? new Date()).getTime();
  const driver = new LocalStorageDriver(baseDir);
  const files = await listLocalUploadFiles(baseDir);

  const skippedUnsafe: string[] = [];
  const skippedYoung: string[] = [];
  const candidates: string[] = [];
  for (const key of files) {
    if (!isAllowedImageKey(key)) {
      skippedUnsafe.push(key);
      continue;
    }
    let mtimeMs: number;
    try {
      mtimeMs = (await stat(join(baseDir, ...key.split('/')))).mtimeMs;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    if (nowMs - mtimeMs < minAgeMs) {
      skippedYoung.push(key);
    } else {
      candidates.push(key);
    }
  }

  const referenced = new Set<string>();
  if (candidates.length > 0) {
    const productImages = await prisma.productImage.findMany({
      where: { objectKey: { in: candidates } },
      select: { objectKey: true },
    });
    for (const image of productImages) {
      referenced.add(image.objectKey);
    }

    const refundEvidenceImages = await prisma.refundEvidenceImage.findMany({
      where: { objectKey: { in: candidates } },
      select: { objectKey: true },
    });
    for (const image of refundEvidenceImages) {
      referenced.add(image.objectKey);
    }

    const urlToKey = new Map(candidates.map((key) => [driver.getPublicUrl(key), key]));
    const orderItems = await prisma.orderItem.findMany({
      where: { productImageUrl: { in: [...urlToKey.keys()] } },
      select: { productImageUrl: true },
    });
    for (const item of orderItems) {
      if (!item.productImageUrl) {
        continue;
      }
      const key = urlToKey.get(item.productImageUrl);
      if (key) {
        referenced.add(key);
      }
    }
  }

  const deleted: string[] = [];
  const skippedReferenced: string[] = [];
  for (const key of candidates.sort()) {
    if (referenced.has(key)) {
      skippedReferenced.push(key);
      continue;
    }
    if (!dryRun) {
      await driver.delete(key);
    }
    deleted.push(key);
  }

  return {
    scanned: files.length,
    deleted,
    skippedReferenced,
    skippedYoung: skippedYoung.sort(),
    skippedUnsafe: skippedUnsafe.sort(),
    dryRun,
  };
}
