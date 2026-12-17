import { z } from 'zod';

export const quoteItemSchema = z.strictObject({
  skuId: z.string().min(1),
  quantity: z.number().int().min(1).max(999),
});

export const quoteSchema = z.strictObject({
  storeId: z.string().min(1),
  items: z.array(quoteItemSchema).min(1).max(100),
});

export type QuoteDto = z.infer<typeof quoteSchema>;
