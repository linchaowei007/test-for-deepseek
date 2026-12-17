import { describe, expect, it } from 'vitest';
import { AppError } from '@supermarket/shared';
import { createOrderSchema } from '../orders/order.schema';
import { createCouponSchema } from './coupon.schema';
import { CouponService, type CouponRuleSnapshot } from './coupon.service';

const validFrom = new Date('2026-01-01T00:00:00.000Z');
const validUntil = new Date('2026-01-31T23:59:59.000Z');

const baseCoupon: CouponRuleSnapshot = {
  thresholdCents: 1000,
  discountCents: 300,
  validFrom,
  validUntil,
  status: 'ACTIVE',
  deletedAt: null,
};

function expectErrorCode(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable('should throw');
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
  }
}

describe('CouponService.calculateDiscount', () => {
  it('applies the reduction when the order total reaches the threshold exactly', () => {
    expect(CouponService.calculateDiscount(baseCoupon, 1000, new Date('2026-01-15T00:00:00Z'))).toBe(
      300,
    );
    expect(1000 - 300).toBe(700);
  });

  it('rejects an order total one cent below the threshold', () => {
    expectErrorCode(
      () =>
        CouponService.calculateDiscount(baseCoupon, 999, new Date('2026-01-15T00:00:00Z')),
      'COUPON_THRESHOLD_NOT_MET',
    );
  });

  it('never discounts more than the order total and keeps payable non-negative', () => {
    const oversizedCoupon: CouponRuleSnapshot = {
      ...baseCoupon,
      thresholdCents: 100,
      discountCents: 500,
    };
    const discountCents = CouponService.calculateDiscount(
      oversizedCoupon,
      100,
      new Date('2026-01-15T00:00:00Z'),
    );
    expect(discountCents).toBe(100);
    expect(100 - discountCents).toBe(0);
  });

  it('uses inclusive validity boundaries and rejects outside the validity window', () => {
    expect(CouponService.calculateDiscount(baseCoupon, 1000, validFrom)).toBe(300);
    expect(CouponService.calculateDiscount(baseCoupon, 1000, validUntil)).toBe(300);

    expectErrorCode(
      () => CouponService.calculateDiscount(baseCoupon, 1000, new Date(validFrom.getTime() - 1)),
      'COUPON_EXPIRED',
    );
    expectErrorCode(
      () => CouponService.calculateDiscount(baseCoupon, 1000, new Date(validUntil.getTime() + 1)),
      'COUPON_EXPIRED',
    );
  });

  it('rejects inactive or deleted coupons', () => {
    expectErrorCode(
      () =>
        CouponService.calculateDiscount(
          { ...baseCoupon, status: 'INACTIVE' },
          1000,
          new Date('2026-01-15T00:00:00Z'),
        ),
      'COUPON_UNAVAILABLE',
    );
    expectErrorCode(
      () =>
        CouponService.calculateDiscount(
          { ...baseCoupon, deletedAt: new Date() },
          1000,
          new Date('2026-01-15T00:00:00Z'),
        ),
      'COUPON_UNAVAILABLE',
    );
  });

  it('rejects non-integer order totals', () => {
    expectErrorCode(
      () => CouponService.calculateDiscount(baseCoupon, 1000.5, new Date('2026-01-15T00:00:00Z')),
      'VALIDATION_ERROR',
    );
  });
});

describe('coupon schemas', () => {
  it('allows at most one coupon per order', () => {
    const baseOrder = {
      storeId: 'store-1',
      items: [{ skuId: 'sku-1', quantity: 1 }],
      address: {
        receiverName: '张三',
        receiverPhone: '13800138000',
        detail: '演示路 2 号',
        latitude: 39.9097,
        longitude: 116.3975,
      },
    };

    expect(createOrderSchema.safeParse({ ...baseOrder, customerCouponId: 'cc-1' }).success).toBe(
      true,
    );
    expect(
      createOrderSchema.safeParse({ ...baseOrder, customerCouponIds: ['cc-1', 'cc-2'] }).success,
    ).toBe(false);
    expect(
      createOrderSchema.safeParse({ ...baseOrder, customerCouponId: ['cc-1', 'cc-2'] }).success,
    ).toBe(false);
  });

  it('validates thresholds, discount bounds and validity range', () => {
    const valid = {
      title: '满 30 减 10',
      thresholdCents: 3000,
      discountCents: 1000,
      totalQuantity: 100,
      validFrom: '2026-01-01T00:00:00.000Z',
      validUntil: '2026-01-31T23:59:59.000Z',
    };

    expect(createCouponSchema.safeParse(valid).success).toBe(true);
    expect(createCouponSchema.safeParse({ ...valid, discountCents: 3000 }).success).toBe(false);
    expect(createCouponSchema.safeParse({ ...valid, discountCents: 12.5 }).success).toBe(false);
    expect(
      createCouponSchema.safeParse({
        ...valid,
        validFrom: valid.validUntil,
        validUntil: valid.validFrom,
      }).success,
    ).toBe(false);
  });
});
