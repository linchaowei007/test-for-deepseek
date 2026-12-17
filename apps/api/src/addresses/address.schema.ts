import { z } from 'zod';

export const createAddressSchema = z.strictObject({
  receiverName: z.string().trim().min(1).max(50),
  receiverPhone: z.string().trim().regex(/^1\d{10}$/, '手机号格式不正确'),
  province: z.string().trim().min(1).max(50),
  city: z.string().trim().min(1).max(50),
  district: z.string().trim().min(1).max(50),
  detail: z.string().trim().min(1).max(200),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  isDefault: z.boolean().optional(),
});

export type CreateAddressDto = z.infer<typeof createAddressSchema>;

export const updateAddressSchema = z
  .strictObject({
    receiverName: z.string().trim().min(1).max(50).optional(),
    receiverPhone: z.string().trim().regex(/^1\d{10}$/, '手机号格式不正确').optional(),
    province: z.string().trim().min(1).max(50).optional(),
    city: z.string().trim().min(1).max(50).optional(),
    district: z.string().trim().min(1).max(50).optional(),
    detail: z.string().trim().min(1).max(200).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    isDefault: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: '至少需要修改一个字段',
  });

export type UpdateAddressDto = z.infer<typeof updateAddressSchema>;

export const reverseGeocodeSchema = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export type ReverseGeocodeDto = z.infer<typeof reverseGeocodeSchema>;
