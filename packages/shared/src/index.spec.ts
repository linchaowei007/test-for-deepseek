import { describe, expect, it } from 'vitest';
import { AppError, ErrorCode } from './errors';
import { ORDER_STATUSES } from './order';

describe('shared constants', () => {
  it('exposes all documented order statuses', () => {
    expect(ORDER_STATUSES).toEqual([
      'PENDING_PAYMENT',
      'PAID',
      'PICKING',
      'DELIVERING',
      'COMPLETED',
      'CANCELLED',
      'REFUNDING',
      'REFUNDED',
    ]);
  });

  it('creates AppError with an error code and default http status', () => {
    const error = new AppError(ErrorCode.INSUFFICIENT_STOCK, '库存不足');
    expect(error.code).toBe('INSUFFICIENT_STOCK');
    expect(error.message).toBe('库存不足');
    expect(error.httpStatus).toBe(400);
  });
});
