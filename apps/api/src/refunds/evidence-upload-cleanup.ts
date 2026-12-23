import type { Prisma, PrismaClient } from '@prisma/client';

export const EVIDENCE_UPLOAD_DAY_MS = 24 * 60 * 60 * 1000;

export interface CleanupExpiredEvidenceUploadsOptions {
  now?: Date;
  retentionMs?: number;
  dryRun?: boolean;
}

export interface CleanupExpiredEvidenceUploadsSummary {
  cutoff: string;
  deleted: number;
  dryRun: boolean;
}

export async function cleanupExpiredEvidenceUploads(
  prisma: Pick<PrismaClient, 'refundEvidenceUpload'> | Prisma.TransactionClient,
  options: CleanupExpiredEvidenceUploadsOptions = {},
): Promise<CleanupExpiredEvidenceUploadsSummary> {
  const now = options.now ?? new Date();
  const retentionMs = options.retentionMs ?? EVIDENCE_UPLOAD_DAY_MS;
  if (!Number.isFinite(retentionMs) || retentionMs < 0) {
    throw new Error(`无效的配额记录保留时长: ${retentionMs}`);
  }
  const dryRun = options.dryRun ?? false;
  const cutoff = new Date(now.getTime() - retentionMs);
  const where = { createdAt: { lt: cutoff } };
  const deleted = dryRun
    ? await prisma.refundEvidenceUpload.count({ where })
    : (await prisma.refundEvidenceUpload.deleteMany({ where })).count;
  return { cutoff: cutoff.toISOString(), deleted, dryRun };
}
