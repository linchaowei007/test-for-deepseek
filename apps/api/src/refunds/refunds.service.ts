import { randomUUID } from 'node:crypto';
import {
  OrderStatus,
  Prisma,
  RefundStatus,
  RefundType,
} from '@prisma/client';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  MAX_REFUND_EVIDENCE_IMAGES,
  orderStatusLabel,
  type OrderStatus as SharedOrderStatus,
} from '@supermarket/shared';
import { decodeImageUpload } from '../integrations/storage/image-upload';
import { assertSafeObjectKey } from '../integrations/storage/object-key';
import { StorageService } from '../integrations/storage/storage.service';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import {
  WechatSubscribeService,
  type RefundCompletedNotificationInput,
} from '../integrations/wechat-subscribe/wechat-subscribe.service';
import { OrderStateMachine } from '../orders/order-state-machine';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService, type RateLimitWindow } from '../redis/rate-limit.service';
import { EVIDENCE_UPLOAD_DAY_MS } from './evidence-upload-cleanup';
import {
  refundEvidenceOrderBy,
  toRefundEvidenceImageViews,
  withRefundEvidenceImageUrls,
  type RefundEvidenceImageView,
} from './refund-view';
import type {
  CreateAdminRefundDto,
  CreateCustomerRefundDto,
  WechatRefundCallbackDto,
} from './refund.schema';

const REFUND_EVIDENCE_PREFIX = 'refunds/';
const EVIDENCE_UPLOAD_MINUTE_MS = 60 * 1000;

export interface RefundEvidenceUploadQuota {
  perMinute: number;
  perDay: number;
}

export const REFUND_EVIDENCE_UPLOAD_QUOTA = Symbol('REFUND_EVIDENCE_UPLOAD_QUOTA');

export const DEFAULT_REFUND_EVIDENCE_UPLOAD_QUOTA: RefundEvidenceUploadQuota = {
  perMinute: 10,
  perDay: 50,
};

const REFUNDABLE_STATUSES: readonly OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.PICKING,
  OrderStatus.DELIVERING,
  OrderStatus.COMPLETED,
];

const RESTORABLE_STATUSES: readonly OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.PICKING,
  OrderStatus.DELIVERING,
  OrderStatus.COMPLETED,
];

const refundOrderInclude = {
  order: {
    select: {
      id: true,
      orderNo: true,
      status: true,
      totalCents: true,
      discountCents: true,
      customerId: true,
      receiverName: true,
    },
  },
  evidenceImages: { orderBy: refundEvidenceOrderBy },
} satisfies Prisma.RefundOrderInclude;

export type RefundOrderWithOrder = Prisma.RefundOrderGetPayload<{
  include: typeof refundOrderInclude;
}>;

export type RefundOrderView = Omit<RefundOrderWithOrder, 'evidenceImages'> & {
  evidenceImages: RefundEvidenceImageView[];
};

export interface UploadRefundEvidenceResult {
  objectKey: string;
  url: string;
  contentType: string;
  size: number;
}

export interface RefundResult {
  id: string;
  refundNo: string;
  orderId: string;
  orderItemId: string | null;
  customerId: string;
  type: RefundType;
  status: RefundStatus;
  amountCents: number;
  reason: string | null;
  fromStatus: OrderStatus;
  providerRefundNo: string | null;
  orderStatus: OrderStatus;
  evidenceImages: RefundEvidenceImageView[];
  createdAt: Date;
  processedAt: Date | null;
  idempotent: boolean;
}

export interface CreatePendingRefundInput {
  order: Pick<Prisma.OrderGetPayload<object>, 'id' | 'customerId' | 'totalCents' | 'discountCents'>;
  orderItemId?: string | null;
  type: RefundType;
  amountCents: number;
  reason?: string | null;
  fromStatus: OrderStatus;
  sourceTransactionId?: string | null;
  evidenceObjectKeys?: string[];
}

function generateRefundNo(now: Date = new Date()): string {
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
  return `RF${timestamp}${String(random).padStart(6, '0')}`;
}

@Injectable()
export class RefundService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wechatPayService: WechatPayService,
    private readonly storageService: StorageService,
    private readonly rateLimitService: RateLimitService,
    @Inject(REFUND_EVIDENCE_UPLOAD_QUOTA)
    private readonly evidenceUploadQuota: RefundEvidenceUploadQuota = DEFAULT_REFUND_EVIDENCE_UPLOAD_QUOTA,
    @Optional() private readonly wechatSubscribeService?: WechatSubscribeService,
  ) {}

  private evidenceUploadWindows(): RateLimitWindow[] {
    return [
      {
        name: 'minute',
        limit: this.evidenceUploadQuota.perMinute,
        windowMs: EVIDENCE_UPLOAD_MINUTE_MS,
      },
      {
        name: 'day',
        limit: this.evidenceUploadQuota.perDay,
        windowMs: EVIDENCE_UPLOAD_DAY_MS,
      },
    ];
  }

  async uploadEvidenceImage(
    customerId: string,
    base64Data: string,
    now: Date = new Date(),
  ): Promise<UploadRefundEvidenceResult> {
    const decoded = decodeImageUpload(base64Data);
    const objectKey = `${REFUND_EVIDENCE_PREFIX}${randomUUID()}.${decoded.ext}`;
    const limiterKey = `refund-evidence:${customerId}`;
    const windows = this.evidenceUploadWindows();
    const limit = await this.rateLimitService.consume(limiterKey, windows);
    if (!limit.allowed) {
      throw new AppError(
        ErrorCode.TOO_MANY_REQUESTS,
        limit.exceededWindow === 'day'
          ? '今日凭证上传次数已达上限，请明天再试'
          : '凭证上传过于频繁，请稍后再试',
        429,
      );
    }

    const dayStart = new Date(now.getTime() - EVIDENCE_UPLOAD_DAY_MS);
    let uploadId: string | null = null;
    try {
      await this.prisma.refundEvidenceUpload.deleteMany({
        where: { customerId, createdAt: { lt: dayStart } },
      });
      const upload = await this.prisma.refundEvidenceUpload.create({
        data: { customerId, objectKey, createdAt: now },
        select: { id: true },
      });
      uploadId = upload.id;
      await this.storageService.put(objectKey, decoded.data, decoded.contentType);
    } catch (error) {
      if (uploadId) {
        await this.prisma.refundEvidenceUpload
          .delete({ where: { id: uploadId } })
          .catch(() => undefined);
      }
      await this.rateLimitService.release(limiterKey, windows).catch(() => undefined);
      throw error;
    }

    return {
      objectKey,
      url: this.storageService.getPublicUrl(objectKey),
      contentType: decoded.contentType,
      size: decoded.data.length,
    };
  }

  private async validateEvidenceObjectKeys(objectKeys: string[]): Promise<void> {
    if (objectKeys.length > MAX_REFUND_EVIDENCE_IMAGES) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `售后凭证最多上传 ${MAX_REFUND_EVIDENCE_IMAGES} 张图片`,
        400,
      );
    }
    if (new Set(objectKeys).size !== objectKeys.length) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '凭证图片包含重复图片', 400);
    }
    for (const objectKey of objectKeys) {
      assertSafeObjectKey(objectKey);
      if (!objectKey.startsWith(REFUND_EVIDENCE_PREFIX)) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          `凭证图片对象键必须以 ${REFUND_EVIDENCE_PREFIX} 开头: ${objectKey}`,
          400,
        );
      }
      if (!(await this.storageService.exists(objectKey))) {
        throw new AppError(ErrorCode.VALIDATION_ERROR, `凭证图片不存在或已失效: ${objectKey}`, 400);
      }
    }
  }

  async requestCustomerRefund(
    customerId: string,
    orderId: string,
    input: CreateCustomerRefundDto,
    now: Date = new Date(),
  ): Promise<RefundResult> {
    const evidenceObjectKeys = input.evidenceObjectKeys ?? [];
    await this.validateEvidenceObjectKeys(evidenceObjectKeys);
    const { refund, direct } = await this.prisma.$transaction(async (tx) => {
      await this.lockOrder(tx, orderId);
      const order = await tx.order.findFirst({
        where: { id: orderId, customerId, deletedAt: null },
      });
      if (!order) {
        throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
      }

      await this.assertNoPendingRefund(tx, order.id);

      if (input.cancelAndRefund) {
        if (order.status !== OrderStatus.PAID) {
          throw new AppError(
            ErrorCode.INVALID_ORDER_STATUS,
            '仅已支付且未拣货的订单可直接取消退款',
            409,
          );
        }
        const remaining = await this.remainingRefundableCents(tx, order);
        const amountCents = input.amountCents ?? remaining;
        if (amountCents !== remaining) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            '取消并退款需全额退回应付金额',
            400,
          );
        }
        const created = await this.createPendingInTransaction(tx, {
          order,
          type: RefundType.CUSTOMER_CANCEL,
          amountCents,
          reason: input.reason || '用户取消订单并退款',
          fromStatus: order.status,
          evidenceObjectKeys,
        });
        return { refund: created, direct: true };
      }

      this.assertRefundableOrderStatus(order.status);
      const paidCents = this.paidCents(order);
      const committed = await this.committedRefundCents(tx, order.id);
      const amountCents = input.amountCents ?? paidCents - committed;
      const created = await this.createPendingInTransaction(tx, {
        order,
        type: RefundType.AFTER_SALE,
        amountCents,
        reason: input.reason || '用户申请售后',
        fromStatus: order.status,
        evidenceObjectKeys,
      });
      return { refund: created, direct: false };
    });

    if (!direct) {
      return this.toResult(refund, refund.order.status, false);
    }
    return this.processRefund(refund.id, now);
  }

  async createAdminRefund(
    input: CreateAdminRefundDto,
    now: Date = new Date(),
  ): Promise<RefundResult> {
    const refund = await this.prisma.$transaction(async (tx) => {
      await this.lockOrder(tx, input.orderId);
      const order = await tx.order.findFirst({
        where: { id: input.orderId, deletedAt: null },
      });
      if (!order) {
        throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
      }
      await this.assertNoPendingRefund(tx, order.id);
      this.assertRefundableOrderStatus(order.status);
      return this.createPendingInTransaction(tx, {
        order,
        type: RefundType.AFTER_SALE,
        amountCents: input.amountCents,
        reason: input.reason || '管理端发起退款',
        fromStatus: order.status,
      });
    });
    return this.processRefund(refund.id, now);
  }

  /**
   * 在已锁定订单的事务内创建 PENDING 退款单（称重退差与超时到账自动退款复用）。
   */
  async createPendingInTransaction(
    tx: Prisma.TransactionClient,
    input: CreatePendingRefundInput,
  ): Promise<RefundOrderWithOrder> {
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '退款金额必须是正整数分', 400);
    }
    if (input.type !== RefundType.LATE_PAYMENT) {
      const paidCents = this.paidCents(input.order);
      const committed = await this.committedRefundCents(tx, input.order.id);
      if (input.amountCents > paidCents - committed) {
        throw new AppError(
          ErrorCode.REFUND_AMOUNT_EXCEEDED,
          `退款金额超过订单剩余可退金额（最多可退 ${Math.max(0, paidCents - committed)} 分）`,
          400,
        );
      }
    }

    const evidenceObjectKeys = input.evidenceObjectKeys ?? [];
    return tx.refundOrder.create({
      data: {
        refundNo: generateRefundNo(),
        orderId: input.order.id,
        orderItemId: input.orderItemId ?? null,
        customerId: input.order.customerId,
        type: input.type,
        status: RefundStatus.PENDING,
        amountCents: input.amountCents,
        reason: input.reason ?? null,
        fromStatus: input.fromStatus,
        sourceTransactionId: input.sourceTransactionId ?? null,
        ...(evidenceObjectKeys.length > 0
          ? {
              evidenceImages: {
                create: evidenceObjectKeys.map((objectKey, index) => ({
                  objectKey,
                  sortOrder: index,
                })),
              },
            }
          : {}),
      },
      include: refundOrderInclude,
    });
  }

  async createLatePaymentRefundInTransaction(
    tx: Prisma.TransactionClient,
    input: {
      order: Pick<Prisma.OrderGetPayload<object>, 'id' | 'customerId' | 'totalCents' | 'discountCents'>;
      amountCents: number;
      reason: string;
      transactionId: string;
    },
  ): Promise<RefundOrderWithOrder> {
    const existing = await tx.refundOrder.findFirst({
      where: {
        orderId: input.order.id,
        type: RefundType.LATE_PAYMENT,
        sourceTransactionId: input.transactionId,
      },
      include: refundOrderInclude,
    });
    if (existing) {
      return existing;
    }
    return this.createPendingInTransaction(tx, {
      order: input.order,
      type: RefundType.LATE_PAYMENT,
      amountCents: input.amountCents,
      reason: input.reason,
      fromStatus: OrderStatus.CANCELLED,
      sourceTransactionId: input.transactionId,
    });
  }

  async approveRefund(refundId: string, now: Date = new Date()): Promise<RefundResult> {
    const existing = await this.prisma.refundOrder.findUnique({
      where: { id: refundId },
      include: refundOrderInclude,
    });
    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, '退款单不存在', 404);
    }
    if (existing.status === RefundStatus.SUCCESS) {
      return this.toResult(existing, existing.order.status, true);
    }
    if (existing.status === RefundStatus.FAILED) {
      throw new AppError(ErrorCode.INVALID_REFUND_STATUS, '退款单已失败，无法审核通过', 409);
    }
    return this.processRefund(refundId, now);
  }

  async processRefund(refundId: string, now: Date = new Date()): Promise<RefundResult> {
    const prepared = await this.prisma.$transaction(async (tx) => {
      const current = await tx.refundOrder.findUnique({
        where: { id: refundId },
        include: refundOrderInclude,
      });
      if (!current) {
        throw new AppError(ErrorCode.NOT_FOUND, '退款单不存在', 404);
      }
      await this.lockOrder(tx, current.orderId);
      const refund = await tx.refundOrder.findUniqueOrThrow({
        where: { id: refundId },
        include: refundOrderInclude,
      });
      if (refund.status === RefundStatus.SUCCESS) {
        return { alreadyDone: true as const, refund };
      }
      if (refund.status === RefundStatus.FAILED) {
        throw new AppError(ErrorCode.INVALID_REFUND_STATUS, '退款单已失败，无法继续退款', 409);
      }

      const order = await tx.order.findUniqueOrThrow({ where: { id: refund.orderId } });
      if (refund.type !== RefundType.LATE_PAYMENT) {
        if (order.status === OrderStatus.REFUNDING) {
          await this.assertNoOtherPendingRefund(tx, order.id, refund.id);
        } else {
          this.assertRefundableOrderStatus(order.status);
          OrderStateMachine.assertTransition(order.status, OrderStatus.REFUNDING);
          const updated = await tx.order.updateMany({
            where: { id: order.id, status: order.status },
            data: { status: OrderStatus.REFUNDING },
          });
          if (updated.count !== 1) {
            throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '订单状态已变化，请重试', 409);
          }
          await tx.refundOrder.update({
            where: { id: refund.id },
            data: { fromStatus: order.status },
          });
          await tx.orderStatusLog.create({
            data: {
              orderId: order.id,
              fromStatus: order.status,
              toStatus: OrderStatus.REFUNDING,
              remark:
                refund.type === RefundType.WEIGHT_DIFFERENCE
                  ? `称重退差发起退款(${refund.refundNo})`
                  : `退款申请通过，进入退款中(${refund.refundNo})`,
            },
          });
        }
      }

      return {
        alreadyDone: false as const,
        refund: { ...refund, fromStatus: order.status },
      };
    });

    if (prepared.alreadyDone) {
      return this.toResult(prepared.refund, prepared.refund.order.status, true);
    }

    const { payload, signature } = this.wechatPayService.requestRefund({
      refundNo: prepared.refund.refundNo,
      amountCents: prepared.refund.amountCents,
      reason: prepared.refund.reason,
    });
    return this.handleWechatRefundCallback(payload, signature, now);
  }

  async rejectRefund(
    refundId: string,
    rejectReason?: string,
    now: Date = new Date(),
  ): Promise<RefundResult> {
    const refund = await this.prisma.$transaction(async (tx) => {
      const current = await tx.refundOrder.findUnique({
        where: { id: refundId },
        include: refundOrderInclude,
      });
      if (!current) {
        throw new AppError(ErrorCode.NOT_FOUND, '退款单不存在', 404);
      }
      await this.lockOrder(tx, current.orderId);
      const locked = await tx.refundOrder.findUniqueOrThrow({
        where: { id: refundId },
        include: refundOrderInclude,
      });
      if (locked.status === RefundStatus.FAILED) {
        return locked;
      }
      if (locked.status !== RefundStatus.PENDING) {
        throw new AppError(ErrorCode.INVALID_REFUND_STATUS, '仅待处理退款单可驳回', 409);
      }
      if (locked.type === RefundType.LATE_PAYMENT) {
        throw new AppError(
          ErrorCode.INVALID_REFUND_STATUS,
          '取消后到账的自动退款不可驳回，请重新发起退款',
          409,
        );
      }

      const order = await tx.order.findUniqueOrThrow({ where: { id: locked.orderId } });
      if (order.status === OrderStatus.REFUNDING) {
        await this.restoreOrderStatus(
          tx,
          order,
          locked.fromStatus,
          `退款申请驳回，订单恢复为 ${orderStatusLabel(locked.fromStatus)}`,
        );
      }

      return tx.refundOrder.update({
        where: { id: locked.id },
        data: {
          status: RefundStatus.FAILED,
          processedAt: now,
          reason: rejectReason
            ? `${locked.reason ? `${locked.reason}；` : ''}驳回原因：${rejectReason}`
            : locked.reason,
        },
        include: refundOrderInclude,
      });
    });

    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: refund.orderId } });
    return this.toResult(refund, order.status, false);
  }

  async handleWechatRefundCallback(
    input: WechatRefundCallbackDto,
    signature?: string,
    now: Date = new Date(),
  ): Promise<RefundResult> {
    if (!this.wechatPayService.verifyRefundCallbackSignature(input, signature)) {
      throw new AppError(ErrorCode.PAYMENT_FAILED, '退款回调验签失败或 Mock 支付未开启', 401);
    }

    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        const found = await tx.refundOrder.findUnique({
          where: { refundNo: input.refundNo },
          include: refundOrderInclude,
        });
        if (!found) {
          throw new AppError(ErrorCode.NOT_FOUND, '退款单不存在', 404);
        }
        await this.lockOrder(tx, found.orderId);
        const refund = await tx.refundOrder.findUniqueOrThrow({
          where: { id: found.id },
          include: refundOrderInclude,
        });
        if (refund.amountCents !== input.amountCents) {
          throw new AppError(ErrorCode.PAYMENT_FAILED, '退款金额与退款单不一致', 400);
        }

        if (refund.status !== RefundStatus.PENDING) {
          if (
            refund.providerRefundNo &&
            refund.providerRefundNo !== input.providerRefundNo
          ) {
            throw new AppError(ErrorCode.CONFLICT, '退款单已使用其他第三方退款单号', 409);
          }
          const order = await tx.order.findUniqueOrThrow({ where: { id: refund.orderId } });
          return {
            result: this.toResult(refund, order.status, true),
            notification: null as RefundCompletedNotificationInput | null,
          };
        }

        const duplicateProvider = await tx.refundOrder.findUnique({
          where: { providerRefundNo: input.providerRefundNo },
          select: { id: true },
        });
        if (duplicateProvider && duplicateProvider.id !== refund.id) {
          throw new AppError(ErrorCode.CONFLICT, '第三方退款单号已被其他退款单使用', 409);
        }

        const updated = await tx.refundOrder.updateMany({
          where: { id: refund.id, status: RefundStatus.PENDING },
          data: {
            status: input.status,
            providerRefundNo: input.providerRefundNo,
            processedAt: now,
          },
        });
        if (updated.count !== 1) {
          throw new AppError(ErrorCode.CONFLICT, '退款单状态已变化，请重试', 409);
        }

        const order = await tx.order.findUniqueOrThrow({ where: { id: refund.orderId } });
        const orderStatus = await this.applyOrderStatusAfterCallback(
          tx,
          order,
          { ...refund, status: input.status, providerRefundNo: input.providerRefundNo, processedAt: now },
          input.status,
        );
        const saved = await tx.refundOrder.findUniqueOrThrow({
          where: { id: refund.id },
          include: refundOrderInclude,
        });
        return {
          result: this.toResult(saved, orderStatus, false),
          notification:
            saved.status === RefundStatus.SUCCESS
              ? {
                  orderId: saved.orderId,
                  orderNo: saved.order.orderNo,
                  customerId: saved.customerId,
                  refundNo: saved.refundNo,
                  amountCents: saved.amountCents,
                  refundedAt: now,
                }
              : null,
        };
      });
      if (outcome.notification) {
        await this.wechatSubscribeService?.notifyRefundCompleted(outcome.notification);
      }
      return outcome.result;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(ErrorCode.CONFLICT, '第三方退款单号已被使用', 409);
      }
      throw error;
    }
  }

  async listAdminRefunds(status?: RefundStatus): Promise<RefundOrderView[]> {
    const refunds = await this.prisma.refundOrder.findMany({
      where: status ? { status } : undefined,
      include: refundOrderInclude,
      orderBy: { createdAt: 'desc' },
    });
    return refunds.map((refund) =>
      withRefundEvidenceImageUrls(refund, (objectKey) => this.storageService.getPublicUrl(objectKey)),
    );
  }

  async getAdminRefund(refundId: string): Promise<RefundOrderView> {
    const refund = await this.prisma.refundOrder.findUnique({
      where: { id: refundId },
      include: refundOrderInclude,
    });
    if (!refund) {
      throw new AppError(ErrorCode.NOT_FOUND, '退款单不存在', 404);
    }
    return withRefundEvidenceImageUrls(refund, (objectKey) =>
      this.storageService.getPublicUrl(objectKey),
    );
  }

  async listCustomerRefunds(customerId: string): Promise<RefundOrderView[]> {
    const refunds = await this.prisma.refundOrder.findMany({
      where: { customerId },
      include: refundOrderInclude,
      orderBy: { createdAt: 'desc' },
    });
    return refunds.map((refund) =>
      withRefundEvidenceImageUrls(refund, (objectKey) => this.storageService.getPublicUrl(objectKey)),
    );
  }

  private async applyOrderStatusAfterCallback(
    tx: Prisma.TransactionClient,
    order: Prisma.OrderGetPayload<object>,
    refund: Prisma.RefundOrderGetPayload<object>,
    callbackStatus: 'SUCCESS' | 'FAILED',
  ): Promise<OrderStatus> {
    if (refund.type === RefundType.LATE_PAYMENT) {
      return order.status;
    }

    if (callbackStatus === 'FAILED') {
      if (order.status !== OrderStatus.REFUNDING) {
        return order.status;
      }
      return this.restoreOrderStatus(
        tx,
        order,
        refund.fromStatus,
        `退款失败，订单恢复为 ${orderStatusLabel(refund.fromStatus)}(${refund.refundNo})`,
      );
    }

    if (order.status !== OrderStatus.REFUNDING) {
      throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '订单当前不在退款中状态', 409);
    }

    const successfulRefunds = await tx.refundOrder.aggregate({
      where: { orderId: order.id, status: RefundStatus.SUCCESS },
      _sum: { amountCents: true },
    });
    const refundedCents = successfulRefunds._sum.amountCents ?? 0;
    if (refundedCents >= this.paidCents(order)) {
      OrderStateMachine.assertTransition(OrderStatus.REFUNDING, OrderStatus.REFUNDED);
      const updated = await tx.order.updateMany({
        where: { id: order.id, status: OrderStatus.REFUNDING },
        data: { status: OrderStatus.REFUNDED },
      });
      if (updated.count !== 1) {
        throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '订单状态已变化，请重试', 409);
      }
      await tx.orderStatusLog.create({
        data: {
          orderId: order.id,
          fromStatus: OrderStatus.REFUNDING,
          toStatus: OrderStatus.REFUNDED,
          remark: `退款完成(${refund.refundNo})`,
        },
      });
      return OrderStatus.REFUNDED;
    }

    if (!RESTORABLE_STATUSES.includes(refund.fromStatus)) {
      throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '订单原状态不允许恢复', 409);
    }
    return this.restoreOrderStatus(
      tx,
      order,
      refund.fromStatus,
      `部分退款完成，订单恢复为 ${orderStatusLabel(refund.fromStatus)}(${refund.refundNo})`,
    );
  }

  private async restoreOrderStatus(
    tx: Prisma.TransactionClient,
    order: Prisma.OrderGetPayload<object>,
    targetStatus: OrderStatus,
    remark: string,
  ): Promise<OrderStatus> {
    OrderStateMachine.assertTransition(order.status, targetStatus);
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data: { status: targetStatus },
    });
    if (updated.count !== 1) {
      throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '订单状态已变化，请重试', 409);
    }
    await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: targetStatus,
        remark,
      },
    });
    return targetStatus;
  }

  private assertRefundableOrderStatus(status: OrderStatus): void {
    if (!REFUNDABLE_STATUSES.includes(status)) {
      throw new AppError(
        ErrorCode.INVALID_ORDER_STATUS,
        `订单状态 ${status as SharedOrderStatus} 不允许退款`,
        409,
      );
    }
  }

  private paidCents(order: {
    totalCents: number;
    discountCents: number;
  }): number {
    return order.totalCents - order.discountCents;
  }

  private async committedRefundCents(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<number> {
    const aggregate = await tx.refundOrder.aggregate({
      where: {
        orderId,
        status: { in: [RefundStatus.PENDING, RefundStatus.SUCCESS] },
      },
      _sum: { amountCents: true },
    });
    return aggregate._sum.amountCents ?? 0;
  }

  async remainingRefundableCents(
    tx: Prisma.TransactionClient,
    order: { id: string; totalCents: number; discountCents: number },
  ): Promise<number> {
    const committed = await this.committedRefundCents(tx, order.id);
    return Math.max(0, this.paidCents(order) - committed);
  }

  private async assertNoPendingRefund(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<void> {
    const pending = await tx.refundOrder.count({
      where: { orderId, status: RefundStatus.PENDING },
    });
    if (pending > 0) {
      throw new AppError(ErrorCode.CONFLICT, '该订单已有待处理的退款申请', 409);
    }
  }

  private async assertNoOtherPendingRefund(
    tx: Prisma.TransactionClient,
    orderId: string,
    currentRefundId: string,
  ): Promise<void> {
    const pending = await tx.refundOrder.count({
      where: {
        orderId,
        status: RefundStatus.PENDING,
        id: { not: currentRefundId },
      },
    });
    if (pending > 0) {
      throw new AppError(ErrorCode.CONFLICT, '该订单存在其他待处理的退款申请', 409);
    }
  }

  private async lockOrder(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
  }

  private toResult(
    refund: Prisma.RefundOrderGetPayload<object> & {
      evidenceImages?: ReadonlyArray<{ id: string; objectKey: string; sortOrder: number }>;
    },
    orderStatus: OrderStatus,
    idempotent: boolean,
  ): RefundResult {
    return {
      id: refund.id,
      refundNo: refund.refundNo,
      orderId: refund.orderId,
      orderItemId: refund.orderItemId,
      customerId: refund.customerId,
      type: refund.type,
      status: refund.status,
      amountCents: refund.amountCents,
      reason: refund.reason,
      fromStatus: refund.fromStatus,
      providerRefundNo: refund.providerRefundNo,
      orderStatus,
      evidenceImages: toRefundEvidenceImageViews(refund.evidenceImages ?? [], (objectKey) =>
        this.storageService.getPublicUrl(objectKey),
      ),
      createdAt: refund.createdAt,
      processedAt: refund.processedAt,
      idempotent,
    };
  }
}
