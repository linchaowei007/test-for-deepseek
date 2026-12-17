import { z } from 'zod';

export const createCustomerRefundSchema = z.strictObject({
  cancelAndRefund: z.boolean().optional(),
  amountCents: z.number().int().positive().max(10_000_000).optional(),
  reason: z.string().trim().max(500).optional(),
});

export type CreateCustomerRefundDto = z.infer<typeof createCustomerRefundSchema>;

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
