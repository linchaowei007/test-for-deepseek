export const PRICING_MODES = ['PIECE', 'WEIGHT'] as const;

export type PricingMode = (typeof PRICING_MODES)[number];

export const REFUND_TYPES = [
  'CUSTOMER_CANCEL',
  'AFTER_SALE',
  'WEIGHT_DIFFERENCE',
  'LATE_PAYMENT',
] as const;

export type RefundType = (typeof REFUND_TYPES)[number];

export const REFUND_STATUSES = ['PENDING', 'SUCCESS', 'FAILED'] as const;

export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const SUPPLEMENT_STATUSES = ['PENDING_PAYMENT', 'PAID'] as const;

export type SupplementStatus = (typeof SUPPLEMENT_STATUSES)[number];

export const MAX_REFUND_EVIDENCE_IMAGES = 6;
