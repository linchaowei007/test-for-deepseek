import { OrderStatus, Prisma } from '@prisma/client';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { CouponService } from '../coupons/coupon.service';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { WechatSubscribeService } from '../integrations/wechat-subscribe/wechat-subscribe.service';
import { OrderStateMachine } from '../orders/order-state-machine';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService, type RateLimitWindow } from '../redis/rate-limit.service';
import { RefundService } from '../refunds/refunds.service';
import type { WechatCallbackDto } from './payment.schema';

const MOCK_PAY_LIMIT: RateLimitWindow = {
  name: 'minute',
  limit: 10,
  windowMs: 60 * 1000,
};

export interface PaymentCallbackResult {
  orderNo: string;
  status: OrderStatus;
  transactionId: string;
  idempotent: boolean;
  autoRefundNo?: string;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly wechatPayService: WechatPayService,
    private readonly couponService: CouponService,
    private readonly refundService: RefundService,
    @Optional() private readonly rateLimitService?: RateLimitService,
    @Optional() private readonly wechatSubscribeService?: WechatSubscribeService,
  ) {}

  private async enforceMockPayRateLimit(customerId: string): Promise<void> {
    if (!this.rateLimitService) {
      return;
    }
    const result = await this.rateLimitService.consume(`payments:mock-pay:${customerId}`, [
      MOCK_PAY_LIMIT,
    ]);
    if (!result.allowed) {
      throw new AppError(ErrorCode.TOO_MANY_REQUESTS, '支付请求过于频繁，请稍后再试', 429);
    }
  }

  async mockPay(customerId: string, orderId: string): Promise<PaymentCallbackResult> {
    await this.enforceMockPayRateLimit(customerId);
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
      const outcome: {
        result: PaymentCallbackResult;
        lateRefundId?: string;
        paymentSuccess?: {
          orderId: string;
          orderNo: string;
          customerId: string;
          amountCents: number;
          paidAt: Date;
        };
      } =
        await this.prisma.$transaction(async (tx) => {
        const existingPayment = await tx.payment.findUnique({
          where: { transactionId: input.transactionId },
          include: { order: true },
        });
        if (existingPayment) {
          if (existingPayment.order.orderNo !== input.orderNo) {
            throw new AppError(ErrorCode.CONFLICT, '支付交易号已被其他订单使用', 409);
          }
          return {
            result: {
              orderNo: existingPayment.order.orderNo,
              status: existingPayment.order.status,
              transactionId: existingPayment.transactionId,
              idempotent: true,
            } satisfies PaymentCallbackResult,
          };
        }

        const order = await tx.order.findUnique({ where: { orderNo: input.orderNo } });
        if (!order) {
          throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
        }
        if (order.totalCents - order.discountCents !== input.amountCents) {
          throw new AppError(ErrorCode.PAYMENT_FAILED, '支付金额与订单金额不一致', 400);
        }

        if (order.status === OrderStatus.CANCELLED) {
          await tx.payment.create({
            data: {
              orderId: order.id,
              transactionId: input.transactionId,
              provider: 'WECHAT_MOCK',
              amountCents: input.amountCents,
              status: 'SUCCESS',
            },
          });
          await tx.orderStatusLog.create({
            data: {
              orderId: order.id,
              fromStatus: OrderStatus.CANCELLED,
              toStatus: OrderStatus.CANCELLED,
              remark: `订单取消后支付到账(${input.transactionId})，自动发起退款`,
            },
          });
          const refund = await this.refundService.createLatePaymentRefundInTransaction(tx, {
            order,
            amountCents: input.amountCents,
            reason: `订单取消或超时后支付到账，自动退款(${input.transactionId})`,
            transactionId: input.transactionId,
          });
          return {
            result: {
              orderNo: order.orderNo,
              status: OrderStatus.CANCELLED,
              transactionId: input.transactionId,
              idempotent: false,
              autoRefundNo: refund.refundNo,
            } satisfies PaymentCallbackResult,
            lateRefundId: refund.id,
          };
        }

        OrderStateMachine.assertTransition(order.status, OrderStatus.PAID);

        const paidAt = new Date();
        const updated = await tx.order.updateMany({
          where: { id: order.id, status: OrderStatus.PENDING_PAYMENT },
          data: { status: OrderStatus.PAID, paidAt },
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
          result: {
            orderNo: order.orderNo,
            status: OrderStatus.PAID,
            transactionId: input.transactionId,
            idempotent: false,
          } satisfies PaymentCallbackResult,
          paymentSuccess: {
            orderId: order.id,
            orderNo: order.orderNo,
            customerId: order.customerId,
            amountCents: input.amountCents,
            paidAt,
          },
        };
      });

      if (outcome.lateRefundId) {
        try {
          await this.refundService.processRefund(outcome.lateRefundId);
        } catch (error) {
          this.logger.warn(
            `订单 ${outcome.result.orderNo} 取消后到账自动退款处理失败，退款单已保留待人工处理: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      if (outcome.paymentSuccess) {
        await this.wechatSubscribeService?.notifyPaymentSuccess(outcome.paymentSuccess);
      }
      return outcome.result;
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
