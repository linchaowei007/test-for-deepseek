import type { Prisma } from '@prisma/client';

export const refundEvidenceOrderBy = [
  { sortOrder: 'asc' as const },
  { createdAt: 'asc' as const },
] satisfies Prisma.RefundEvidenceImageOrderByWithRelationInput[];

export interface RefundEvidenceImageView {
  id: string;
  objectKey: string;
  url: string;
  sortOrder: number;
}

export function toRefundEvidenceImageViews(
  images: ReadonlyArray<{ id: string; objectKey: string; sortOrder: number }>,
  getPublicUrl: (objectKey: string) => string,
): RefundEvidenceImageView[] {
  return images.map((image) => ({
    id: image.id,
    objectKey: image.objectKey,
    url: getPublicUrl(image.objectKey),
    sortOrder: image.sortOrder,
  }));
}

export function withRefundEvidenceImageUrls<
  T extends {
    evidenceImages: ReadonlyArray<{ id: string; objectKey: string; sortOrder: number }>;
  },
>(
  refund: T,
  getPublicUrl: (objectKey: string) => string,
): Omit<T, 'evidenceImages'> & { evidenceImages: RefundEvidenceImageView[] } {
  return {
    ...refund,
    evidenceImages: toRefundEvidenceImageViews(refund.evidenceImages, getPublicUrl),
  };
}
