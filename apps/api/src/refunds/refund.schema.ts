import { MAX_REFUND_EVIDENCE_IMAGES } from '@supermarket/shared';
import { z } from 'zod';

export const refundEvidenceObjectKeysSchema = z
  .array(z.string().trim().min(1).max(200))
  .max(MAX_REFUND_EVIDENCE_IMAGES, `最多上传 ${MAX_REFUND_EVIDENCE_IMAGES} 张凭证图片`)
  .refine((keys) => new Set(keys).size === keys.length, { message: '凭证图片包含重复图片' });

export const createCustomerRefundSchema = z.strictObject({
  cancelAndRefund: z.boolean().optional(),
  amountCents: z.number().int().positive().max(10_000_000).optional(),
  reason: z.string().trim().max(500).optional(),
  evidenceObjectKeys: refundEvidenceObjectKeysSchema.optional(),
});

export type CreateCustomerRefundDto = z.infer<typeof createCustomerRefundSchema>;

export const uploadRefundEvidenceSchema = z.strictObject({
  data: z.string().min(1),
});

export type UploadRefundEvidenceDto = z.infer<typeof uploadRefundEvidenceSchema>;

export const createAdminRefundSchema = z.strictObject({
  orderId: z.string().trim().min(1),
  amountCents: z.number().int().positive().max(10_000_000),
  reason: z.string().trim().max(500).optional(),
});

export type CreateAdminRefundDto = z.infer<typeof createAdminRefundSchema>;

export const rejectRefundSchema = z.strictObject({
  reason: z.string().trim().max(500).optional(),
});

export type RejectRefundDto = z.infer<typeof rejectRefundSchema>;

export const refundStatusQuerySchema = z.object({
  status: z.enum(['PENDING', 'SUCCESS', 'FAILED']).optional(),
});

export type RefundStatusQuery = z.infer<typeof refundStatusQuerySchema>;

export const wechatRefundCallbackSchema = z.strictObject({
  refundNo: z.string().trim().min(1),
  providerRefundNo: z.string().trim().min(1).max(64),
  amountCents: z.number().int().positive(),
  status: z.enum(['SUCCESS', 'FAILED']),
});

export type WechatRefundCallbackDto = z.infer<typeof wechatRefundCallbackSchema>;

export const recordActualWeightSchema = z.strictObject({
  actualWeightGrams: z.number().int().min(1).max(100_000),
});

export type RecordActualWeightDto = z.infer<typeof recordActualWeightSchema>;
