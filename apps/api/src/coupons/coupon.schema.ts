import { z } from 'zod';

export const createCouponSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(100),
    thresholdCents: z.number().int().min(1).max(10_000_000),
    discountCents: z.number().int().min(1).max(10_000_000),
    totalQuantity: z.number().int().min(1).max(1_000_000),
    validFrom: z.coerce.date(),
    validUntil: z.coerce.date(),
  })
  .refine((value) => value.discountCents < value.thresholdCents, {
    message: '优惠金额必须小于门槛金额',
    path: ['discountCents'],
  })
  .refine((value) => value.validUntil > value.validFrom, {
    message: '结束时间必须晚于开始时间',
    path: ['validUntil'],
  });

export type CreateCouponDto = z.infer<typeof createCouponSchema>;

export const updateCouponSchema = z.strictObject({
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

export type UpdateCouponDto = z.infer<typeof updateCouponSchema>;

export const issueCouponSchema = z.strictObject({
  customerId: z.string().trim().min(1),
});

export type IssueCouponDto = z.infer<typeof issueCouponSchema>;
