import { OrderStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { AppError } from '@supermarket/shared';
import { OrderStateMachine } from './order-state-machine';

describe('OrderStateMachine', () => {
  it.each([
    [OrderStatus.PENDING_PAYMENT, OrderStatus.PAID],
    [OrderStatus.PENDING_PAYMENT, OrderStatus.CANCELLED],
    [OrderStatus.PAID, OrderStatus.PICKING],
    [OrderStatus.PAID, OrderStatus.REFUNDING],
    [OrderStatus.PICKING, OrderStatus.DELIVERING],
    [OrderStatus.PICKING, OrderStatus.REFUNDING],
    [OrderStatus.DELIVERING, OrderStatus.COMPLETED],
    [OrderStatus.DELIVERING, OrderStatus.REFUNDING],
    [OrderStatus.COMPLETED, OrderStatus.REFUNDING],
    [OrderStatus.REFUNDING, OrderStatus.REFUNDED],
    [OrderStatus.REFUNDING, OrderStatus.PAID],
    [OrderStatus.REFUNDING, OrderStatus.PICKING],
    [OrderStatus.REFUNDING, OrderStatus.DELIVERING],
    [OrderStatus.REFUNDING, OrderStatus.COMPLETED],
  ])('allows %s -> %s', (from, to) => {
    expect(OrderStateMachine.canTransition(from, to)).toBe(true);
    expect(() => OrderStateMachine.assertTransition(from, to)).not.toThrow();
  });

  it.each([
    [OrderStatus.PENDING_PAYMENT, OrderStatus.PICKING],
    [OrderStatus.PENDING_PAYMENT, OrderStatus.REFUNDING],
    [OrderStatus.PENDING_PAYMENT, OrderStatus.COMPLETED],
    [OrderStatus.CANCELLED, OrderStatus.REFUNDING],
    [OrderStatus.PAID, OrderStatus.CANCELLED],
    [OrderStatus.CANCELLED, OrderStatus.PAID],
    [OrderStatus.REFUNDED, OrderStatus.PAID],
    [OrderStatus.REFUNDING, OrderStatus.CANCELLED],
    [OrderStatus.COMPLETED, OrderStatus.CANCELLED],
  ])('rejects %s -> %s', (from, to) => {
    expect(OrderStateMachine.canTransition(from, to)).toBe(false);
    try {
      OrderStateMachine.assertTransition(from, to);
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('INVALID_ORDER_STATUS');
    }
  });

  it('treats CANCELLED and REFUNDED as terminal states', () => {
    for (const status of Object.values(OrderStatus)) {
      expect(OrderStateMachine.canTransition(OrderStatus.CANCELLED, status)).toBe(false);
      expect(OrderStateMachine.canTransition(OrderStatus.REFUNDED, status)).toBe(false);
    }
  });
});
