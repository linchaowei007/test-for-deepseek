export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'PICKING',
  'DELIVERING',
  'COMPLETED',
  'CANCELLED',
  'REFUNDING',
  'REFUNDED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
