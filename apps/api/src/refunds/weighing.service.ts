import {
  OrderStatus,
  Prisma,
  PricingMode,
  RefundType,
  SupplementStatus,
} from '@prisma/client';
import { Injectable, Optional } from '@nestjs/common';
import { AppError, ErrorCode, calculateWeightPriceCents } from '@supermarket/shared';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService, type RateLimitWindow } from '../redis/rate-limit.service';
import { RefundService, type RefundResult } from './refunds.service';

const SUPPLEMENT_MOCK_PAY_LIMIT: RateLimitWindow = {
  name: 'minute',
  limit: 10,
  windowMs: 60 * 1000,
};

export interface SupplementChargeView {
  id: string;
  chargeNo: string;
  orderId: string;
  orderItemId: string;
  customerId: string;
  amountCents: number;
  status: SupplementStatus;
  providerTransactionId: string | null;
  createdAt: Date;
  paidAt: Date | null;
}

export interface WeighingResult {
  orderId: string;
  orderItemId: string;
  estimatedWeightGrams: number;
  actualWeightGrams: number;
  estimatedSubtotalCents: number;
  actualSubtotalCents: number;
  differenceCents: number;
  refund: RefundResult | null;
  supplement: SupplementChargeView | null;
}

function generateChargeNo(now: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const timestamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');
  const random = Math.floor(Math.random() * 1_000_000);
  return `SC${timestamp}${String(random).padStart(6, '0')}`;
}

@Injectable()
export class WeighingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refundService: RefundService,
    private readonly wechatPayService: WechatPayService,
    @Optional() private readonly rateLimitService?: RateLimitService,
  ) {}

  async recordActualWeight(
    orderId: string,
    itemId: string,
    actualWeightGrams: number,
    now: Date = new Date(),
  ): Promise<WeighingResult> {
    const prepared = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const order = await tx.order.findFirst({
        where: { id: orderId, deletedAt: null },
      });
      if (!order) {
        throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
      }
      if (order.status !== OrderStatus.PICKING) {
        throw new AppError(
          ErrorCode.INVALID_ORDER_STATUS,
          '仅拣货中的订单可录入实际重量',
          409,
        );
      }
      const pendingRefundCount = await tx.refundOrder.count({
        where: { orderId, status: 'PENDING' },
      });
      if (pendingRefundCount > 0) {
        throw new AppError(ErrorCode.CONFLICT, '订单存在待处理退款，暂时无法称重结算', 409);
      }

      const item = await tx.orderItem.findFirst({
        where: { id: itemId, orderId },
      });
      if (!item) {
        throw new AppError(ErrorCode.NOT_FOUND, '订单商品不存在', 404);
      }
      if (item.pricingMode !== PricingMode.WEIGHT) {
        throw new AppError(ErrorCode.INVALID_WEIGHT_RECORD, '仅称重商品可录入实际重量', 400);
      }
      if (item.actualWeightGrams !== null || item.weightRecordedAt !== null) {
        throw new AppError(ErrorCode.CONFLICT, '该商品实际重量已录入，不能重复结算', 409);
      }
      const estimatedWeightGrams = item.estimatedWeightGrams;
      if (!estimatedWeightGrams || !Number.isInteger(estimatedWeightGrams) || estimatedWeightGrams < 1) {
        throw new AppError(ErrorCode.INTERNAL_ERROR, '称重商品缺少预估重量快照', 500);
      }

      const actualSubtotalCents = calculateWeightPriceCents(item.unitPriceCents, actualWeightGrams);
      const differenceCents = actualSubtotalCents - item.subtotalCents;

      const updatedItem = await tx.orderItem.updateMany({
        where: {
          id: item.id,
          orderId,
          actualWeightGrams: null,
          weightRecordedAt: null,
        },
        data: {
          actualWeightGrams,
          actualSubtotalCents,
          weightRecordedAt: now,
        },
      });
      if (updatedItem.count !== 1) {
        throw new AppError(ErrorCode.CONFLICT, '该商品实际重量已录入，不能重复结算', 409);
      }

      let pendingRefund:
        | { id: string }
        | null = null;
      if (differenceCents < 0) {
        const remainingRefundable = await this.refundService.remainingRefundableCents(tx, order);
        const refundAmountCents = Math.min(-differenceCents, remainingRefundable);
        if (refundAmountCents > 0) {
          const refund = await this.refundService.createPendingInTransaction(tx, {
            order,
            orderItemId: item.id,
            type: RefundType.WEIGHT_DIFFERENCE,
            amountCents: refundAmountCents,
            reason: `称重差异退差：预估 ${estimatedWeightGrams}g，实称 ${actualWeightGrams}g`,
            fromStatus: order.status,
          });
          pendingRefund = { id: refund.id };
        }
      }

      let supplement: SupplementChargeView | null = null;
      if (differenceCents > 0) {
        const created = await tx.supplementCharge.create({
          data: {
            chargeNo: generateChargeNo(now),
            orderId: order.id,
            orderItemId: item.id,
            customerId: order.customerId,
            amountCents: differenceCents,
            status: SupplementStatus.PENDING_PAYMENT,
          },
        });
        supplement = this.toSupplementView(created);
      }

      return {
        orderId: order.id,
        orderItemId: item.id,
        estimatedWeightGrams,
        actualWeightGrams,
        estimatedSubtotalCents: item.subtotalCents,
        actualSubtotalCents,
        differenceCents,
        pendingRefundId: pendingRefund?.id ?? null,
        supplement,
      };
    });

    const refund = prepared.pendingRefundId
      ? await this.refundService.processRefund(prepared.pendingRefundId, now)
      : null;

    return {
      orderId: prepared.orderId,
      orderItemId: prepared.orderItemId,
      estimatedWeightGrams: prepared.estimatedWeightGrams,
      actualWeightGrams: prepared.actualWeightGrams,
      estimatedSubtotalCents: prepared.estimatedSubtotalCents,
      actualSubtotalCents: prepared.actualSubtotalCents,
      differenceCents: prepared.differenceCents,
      refund,
      supplement: prepared.supplement,
    };
  }

  async collectSupplementWithMock(
    chargeId: string,
    now: Date = new Date(),
  ): Promise<SupplementChargeView & { idempotent: boolean }> {
    if (this.rateLimitService) {
      const result = await this.rateLimitService.consume(`supplements:mock-pay:${chargeId}`, [
        SUPPLEMENT_MOCK_PAY_LIMIT,
      ]);
      if (!result.allowed) {
        throw new AppError(ErrorCode.TOO_MANY_REQUESTS, '支付请求过于频繁，请稍后再试', 429);
      }
    }
    if (!this.wechatPayService.isMockEnabled()) {
      throw new AppError(ErrorCode.FORBIDDEN, 'Mock 支付未开启', 403);
    }
    return this.prisma.$transaction(async (tx) => {
      const charge = await tx.supplementCharge.findUnique({ where: { id: chargeId } });
      if (!charge) {
        throw new AppError(ErrorCode.NOT_FOUND, '补差单不存在', 404);
      }
      if (charge.status === SupplementStatus.PAID) {
        return { ...this.toSupplementView(charge), idempotent: true };
      }
      const updated = await tx.supplementCharge.updateMany({
        where: { id: charge.id, status: SupplementStatus.PENDING_PAYMENT },
        data: {
          status: SupplementStatus.PAID,
          providerTransactionId: `mock-supplement-${charge.chargeNo}`,
          paidAt: now,
        },
      });
      if (updated.count !== 1) {
        throw new AppError(ErrorCode.CONFLICT, '补差单状态已变化，请重试', 409);
      }
      const saved = await tx.supplementCharge.findUniqueOrThrow({ where: { id: charge.id } });
      return { ...this.toSupplementView(saved), idempotent: false };
    });
  }

  listSupplements(orderId: string): Promise<SupplementChargeView[]> {
    return this.prisma.supplementCharge
      .findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } })
      .then((rows) => rows.map((row) => this.toSupplementView(row)));
  }

  private toSupplementView(
    row: Prisma.SupplementChargeGetPayload<object>,
  ): SupplementChargeView {
    return {
      id: row.id,
      chargeNo: row.chargeNo,
      orderId: row.orderId,
      orderItemId: row.orderItemId,
      customerId: row.customerId,
      amountCents: row.amountCents,
      status: row.status,
      providerTransactionId: row.providerTransactionId,
      createdAt: row.createdAt,
      paidAt: row.paidAt,
    };
  }
}
