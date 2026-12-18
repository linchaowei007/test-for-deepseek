import { describe, expect, it } from 'vitest';
import { AppError, ErrorCode } from './errors';
import { ORDER_STATUSES, orderStatusLabel } from './order';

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

  it('maps every order status to its Chinese display label', () => {
    expect(ORDER_STATUSES.map((status) => orderStatusLabel(status))).toEqual([
      '待支付',
      '已支付',
      '拣货中',
      '配送中',
      '已完成',
      '已取消',
      '退款中',
      '已退款',
    ]);
  });

  it('exposes a rate limit error code', () => {
    expect(ErrorCode.TOO_MANY_REQUESTS).toBe('TOO_MANY_REQUESTS');
  });

  it('creates AppError with an error code and default http status', () => {
    const error = new AppError(ErrorCode.INSUFFICIENT_STOCK, '库存不足');
    expect(error.code).toBe('INSUFFICIENT_STOCK');
    expect(error.message).toBe('库存不足');
    expect(error.httpStatus).toBe(400);
  });
});
