import { OrderStatus } from '@prisma/client';
import { AppError, ErrorCode } from '@supermarket/shared';

const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: [OrderStatus.PAID, OrderStatus.CANCELLED],
  PAID: [OrderStatus.PICKING, OrderStatus.REFUNDING],
  PICKING: [OrderStatus.DELIVERING, OrderStatus.REFUNDING],
  DELIVERING: [OrderStatus.COMPLETED, OrderStatus.REFUNDING],
  COMPLETED: [OrderStatus.REFUNDING],
  CANCELLED: [],
  REFUNDING: [
    OrderStatus.REFUNDED,
    OrderStatus.PAID,
    OrderStatus.PICKING,
    OrderStatus.DELIVERING,
    OrderStatus.COMPLETED,
  ],
  REFUNDED: [],
};

export class OrderStateMachine {
  static canTransition(from: OrderStatus, to: OrderStatus): boolean {
    return ALLOWED_TRANSITIONS[from].includes(to);
  }

  static assertTransition(from: OrderStatus, to: OrderStatus): void {
    if (!this.canTransition(from, to)) {
      throw new AppError(
        ErrorCode.INVALID_ORDER_STATUS,
        `订单状态不允许从 ${from} 流转到 ${to}`,
        409,
      );
    }
  }
}
