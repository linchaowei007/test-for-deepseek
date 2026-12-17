import { z } from 'zod';

export const wechatCallbackSchema = z.strictObject({
  orderNo: z.string().trim().min(1),
  transactionId: z.string().trim().min(1).max(64),
  amountCents: z.number().int().positive(),
});

export type WechatCallbackDto = z.infer<typeof wechatCallbackSchema>;

export const mockPaySchema = z.strictObject({
  orderId: z.string().trim().min(1),
});

export type MockPayDto = z.infer<typeof mockPaySchema>;
