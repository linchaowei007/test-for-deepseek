import { OrderStatus, Prisma } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { CouponService } from '../coupons/coupon.service';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { OrderStateMachine } from '../orders/order-state-machine';
import { PrismaService } from '../prisma/prisma.service';
import type { WechatCallbackDto } from './payment.schema';

export interface PaymentCallbackResult {
  orderNo: string;
  status: OrderStatus;
  transactionId: string;
  idempotent: boolean;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wechatPayService: WechatPayService,
    private readonly couponService: CouponService,
  ) {}

  async mockPay(customerId: string, orderId: string): Promise<PaymentCallbackResult> {
    if (!this.wechatPayService.isMockEnabled()) {
      throw new AppError(ErrorCode.FORBIDDEN, 'Mock 支付未开启', 403);
    }

    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId, deletedAt: null },
      include: { payments: { orderBy: { createdAt: 'asc' } } },
    });
    if (!order) {
      throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
    }

    const existingPayment = order.payments[0];
    if (order.status === OrderStatus.PAID && existingPayment) {
      return {
        orderNo: order.orderNo,
        status: order.status,
        transactionId: existingPayment.transactionId,
        idempotent: true,
      };
    }

    OrderStateMachine.assertTransition(order.status, OrderStatus.PAID);

    const payload = {
      orderNo: order.orderNo,
      transactionId: `mock-${order.orderNo}`,
      amountCents: order.totalCents - order.discountCents,
    };
    const signature = this.wechatPayService.computeMockSignature(payload);
    return this.handleWechatCallback(payload, signature);
  }

  async handleWechatCallback(
    input: WechatCallbackDto,
    signature?: string,
  ): Promise<PaymentCallbackResult> {
    if (!this.wechatPayService.verifyCallbackSignature(input, signature)) {
      throw new AppError(ErrorCode.PAYMENT_FAILED, '支付回调验签失败或 Mock 支付未开启', 401);
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existingPayment = await tx.payment.findUnique({
          where: { transactionId: input.transactionId },
          include: { order: true },
        });
        if (existingPayment) {
          if (existingPayment.order.orderNo !== input.orderNo) {
            throw new AppError(ErrorCode.CONFLICT, '支付交易号已被其他订单使用', 409);
          }
          return {
            orderNo: existingPayment.order.orderNo,
            status: existingPayment.order.status,
            transactionId: existingPayment.transactionId,
            idempotent: true,
          };
        }

        const order = await tx.order.findUnique({ where: { orderNo: input.orderNo } });
        if (!order) {
          throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
        }
        if (order.totalCents - order.discountCents !== input.amountCents) {
          throw new AppError(ErrorCode.PAYMENT_FAILED, '支付金额与订单金额不一致', 400);
        }

        OrderStateMachine.assertTransition(order.status, OrderStatus.PAID);

        const updated = await tx.order.updateMany({
          where: { id: order.id, status: OrderStatus.PENDING_PAYMENT },
          data: { status: OrderStatus.PAID, paidAt: new Date() },
        });
        if (updated.count !== 1) {
          throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '订单状态已变化，请重试', 409);
        }

        await tx.orderStatusLog.create({
          data: {
            orderId: order.id,
            fromStatus: order.status,
            toStatus: OrderStatus.PAID,
            remark: `微信支付成功(${input.transactionId})`,
          },
        });
        await this.couponService.redeemForOrder(tx, order);
        await tx.payment.create({
          data: {
            orderId: order.id,
            transactionId: input.transactionId,
            provider: 'WECHAT_MOCK',
            amountCents: input.amountCents,
            status: 'SUCCESS',
          },
        });

        return {
          orderNo: order.orderNo,
          status: OrderStatus.PAID,
          transactionId: input.transactionId,
          idempotent: false,
        };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existingPayment = await this.prisma.payment.findUnique({
          where: { transactionId: input.transactionId },
          include: { order: true },
        });
        if (existingPayment && existingPayment.order.orderNo === input.orderNo) {
          return {
            orderNo: existingPayment.order.orderNo,
            status: existingPayment.order.status,
            transactionId: existingPayment.transactionId,
            idempotent: true,
          };
        }
      }
      throw error;
    }
  }
}
