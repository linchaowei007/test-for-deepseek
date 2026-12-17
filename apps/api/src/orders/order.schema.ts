import { AppError, ErrorCode } from '@supermarket/shared';
import { z } from 'zod';

export const orderItemSchema = z.strictObject({
  skuId: z.string().min(1),
  quantity: z.number().int().min(1).max(999),
  estimatedWeightGrams: z.number().int().min(1).max(100_000).optional(),
});

export const inlineOrderAddressSchema = z.strictObject({
  receiverName: z.string().trim().min(1).max(50),
  receiverPhone: z.string().trim().regex(/^1\d{10}$/, '手机号格式不正确'),
  detail: z.string().trim().min(1).max(200),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const createOrderSchema = z
  .strictObject({
    storeId: z.string().min(1),
    items: z.array(orderItemSchema).min(1).max(100),
    address: inlineOrderAddressSchema.optional(),
    addressId: z.string().trim().min(1).optional(),
    remark: z.string().trim().max(200).optional(),
    customerCouponId: z.string().min(1).optional(),
  })
  .refine((value) => Boolean(value.address) !== Boolean(value.addressId), {
    message: '收货地址必须二选一：提供 address 或 addressId',
    path: ['address'],
  });

export type CreateOrderDto = z.infer<typeof createOrderSchema>;

export const idempotencyKeySchema = z.string().trim().min(1).max(100);

export function parseIdempotencyKey(value: string | undefined): string {
  const result = idempotencyKeySchema.safeParse(value);
  if (!result.success) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '缺少或非法的 Idempotency-Key 请求头', 400);
  }
  return result.data;
}

export const orderStatusQuerySchema = z.object({
  status: z
    .enum([
      'PENDING_PAYMENT',
      'PAID',
      'PICKING',
      'DELIVERING',
      'COMPLETED',
      'CANCELLED',
      'REFUNDING',
      'REFUNDED',
    ])
    .optional(),
});

export type OrderStatusQuery = z.infer<typeof orderStatusQuerySchema>;

export const orderTransitionSchema = z.strictObject({
  toStatus: z.enum(['PICKING', 'DELIVERING', 'COMPLETED']),
});

export type OrderTransitionDto = z.infer<typeof orderTransitionSchema>;
