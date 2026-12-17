export const COUPON_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

export type CouponStatus = (typeof COUPON_STATUSES)[number];

export const CUSTOMER_COUPON_STATUSES = ['AVAILABLE', 'LOCKED', 'USED'] as const;

export type CustomerCouponStatus = (typeof CUSTOMER_COUPON_STATUSES)[number];
