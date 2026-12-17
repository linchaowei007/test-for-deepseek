import {
  CouponStatus as PrismaCouponStatus,
  CustomerCouponStatus as PrismaCustomerCouponStatus,
  Prisma,
} from '@prisma/client';
import { Injectable } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  type CouponStatus,
  type CustomerCouponStatus,
} from '@supermarket/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface CouponRuleSnapshot {
  thresholdCents: number;
  discountCents: number;
  validFrom: Date;
  validUntil: Date;
  status: CouponStatus;
  deletedAt: Date | null;
}

export interface CreateCouponInput {
  title: string;
  thresholdCents: number;
  discountCents: number;
  totalQuantity: number;
  validFrom: Date;
  validUntil: Date;
}

export interface CouponPreview {
  customerCouponId: string;
  couponId: string;
  title: string;
  thresholdCents: number;
  couponDiscountCents: number;
  discountCents: number;
  payableCents: number;
}

export interface AvailableCouponView {
  id: string;
  title: string;
  thresholdCents: number;
  discountCents: number;
  totalQuantity: number;
  claimedCount: number;
  remainingQuantity: number;
  validFrom: Date;
  validUntil: Date;
  status: CouponStatus;
  claimedByMe: boolean;
}

export interface CustomerCouponView {
  id: string;
  couponId: string;
  title: string;
  thresholdCents: number;
  discountCents: number;
  validFrom: Date;
  validUntil: Date;
  status: CustomerCouponStatus;
  expired: boolean;
  notStarted: boolean;
  lockedOrderId: string | null;
  usedOrderId: string | null;
  createdAt: Date;
  usedAt: Date | null;
}

export interface AdminCouponView {
  id: string;
  title: string;
  thresholdCents: number;
  discountCents: number;
  totalQuantity: number;
  claimedCount: number;
  usedCount: number;
  validFrom: Date;
  validUntil: Date;
  status: CouponStatus;
  createdAt: Date;
  updatedAt: Date;
}

type CouponDb = Pick<Prisma.TransactionClient, 'coupon' | 'customerCoupon' | 'customer'>;

const customerCouponInclude = {
  coupon: true,
} satisfies Prisma.CustomerCouponInclude;

type CustomerCouponWithCoupon = Prisma.CustomerCouponGetPayload<{
  include: typeof customerCouponInclude;
}>;

@Injectable()
export class CouponService {
  constructor(private readonly prisma: PrismaService) {}

  static calculateDiscount(
    coupon: CouponRuleSnapshot,
    totalCents: number,
    now: Date = new Date(),
  ): number {
    if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '订单金额必须是非负整数分', 400);
    }
    if (
      !Number.isSafeInteger(coupon.thresholdCents) ||
      coupon.thresholdCents < 0 ||
      !Number.isSafeInteger(coupon.discountCents) ||
      coupon.discountCents <= 0
    ) {
      throw new AppError(ErrorCode.INTERNAL_ERROR, '优惠券配置异常', 500);
    }
    if (coupon.status !== PrismaCouponStatus.ACTIVE || coupon.deletedAt) {
      throw new AppError(ErrorCode.COUPON_UNAVAILABLE, '优惠券不可用', 409);
    }
    if (now < coupon.validFrom) {
      throw new AppError(ErrorCode.COUPON_EXPIRED, '优惠券尚未生效', 400);
    }
    if (now > coupon.validUntil) {
      throw new AppError(ErrorCode.COUPON_EXPIRED, '优惠券已过期', 400);
    }
    if (totalCents < coupon.thresholdCents) {
      throw new AppError(ErrorCode.COUPON_THRESHOLD_NOT_MET, '订单金额未达到优惠券使用门槛', 400);
    }
    return Math.min(coupon.discountCents, totalCents);
  }

  async preview(
    customerId: string,
    customerCouponId: string,
    totalCents: number,
    db: CouponDb = this.prisma,
    now: Date = new Date(),
  ): Promise<CouponPreview> {
    const customerCoupon = await db.customerCoupon.findUnique({
      where: { id: customerCouponId },
      include: customerCouponInclude,
    });
    if (!customerCoupon) {
      throw new AppError(ErrorCode.COUPON_NOT_FOUND, '优惠券不存在', 404);
    }
    if (customerCoupon.customerId !== customerId) {
      throw new AppError(ErrorCode.COUPON_NOT_OWNED, '优惠券不属于当前用户', 403);
    }
    if (customerCoupon.status !== PrismaCustomerCouponStatus.AVAILABLE) {
      throw new AppError(ErrorCode.COUPON_UNAVAILABLE, '优惠券已被锁定或使用', 409);
    }

    const discountCents = CouponService.calculateDiscount(
      {
        thresholdCents: customerCoupon.coupon.thresholdCents,
        discountCents: customerCoupon.coupon.discountCents,
        validFrom: customerCoupon.coupon.validFrom,
        validUntil: customerCoupon.coupon.validUntil,
        status: customerCoupon.coupon.status,
        deletedAt: customerCoupon.coupon.deletedAt,
      },
      totalCents,
      now,
    );

    return {
      customerCouponId: customerCoupon.id,
      couponId: customerCoupon.couponId,
      title: customerCoupon.coupon.title,
      thresholdCents: customerCoupon.coupon.thresholdCents,
      couponDiscountCents: customerCoupon.coupon.discountCents,
      discountCents,
      payableCents: totalCents - discountCents,
    };
  }

  async lockForOrder(
    tx: Prisma.TransactionClient,
    input: {
      customerCouponId: string;
      customerId: string;
      orderId: string;
      now?: Date;
    },
  ): Promise<void> {
    const updated = await tx.customerCoupon.updateMany({
      where: {
        id: input.customerCouponId,
        customerId: input.customerId,
        status: PrismaCustomerCouponStatus.AVAILABLE,
        lockedOrderId: null,
        usedOrderId: null,
      },
      data: {
        status: PrismaCustomerCouponStatus.LOCKED,
        lockedOrderId: input.orderId,
        lockedAt: input.now ?? new Date(),
      },
    });
    if (updated.count !== 1) {
      throw new AppError(ErrorCode.COUPON_UNAVAILABLE, '优惠券已被占用，请重新选择', 409);
    }
  }

  async redeemForOrder(
    tx: Prisma.TransactionClient,
    order: { id: string; customerCouponId: string | null },
    now: Date = new Date(),
  ): Promise<void> {
    if (!order.customerCouponId) {
      return;
    }
    const updated = await tx.customerCoupon.updateMany({
      where: {
        id: order.customerCouponId,
        status: PrismaCustomerCouponStatus.LOCKED,
        lockedOrderId: order.id,
        usedOrderId: null,
      },
      data: {
        status: PrismaCustomerCouponStatus.USED,
        usedOrderId: order.id,
        usedAt: now,
        lockedOrderId: null,
        lockedAt: null,
      },
    });
    if (updated.count !== 1) {
      throw new AppError(ErrorCode.COUPON_UNAVAILABLE, '优惠券核销失败', 409);
    }
  }

  async releaseForOrder(
    tx: Prisma.TransactionClient,
    order: { id: string; customerCouponId: string | null },
  ): Promise<void> {
    if (!order.customerCouponId) {
      return;
    }
    const updated = await tx.customerCoupon.updateMany({
      where: {
        id: order.customerCouponId,
        status: PrismaCustomerCouponStatus.LOCKED,
        lockedOrderId: order.id,
        usedOrderId: null,
      },
      data: {
        status: PrismaCustomerCouponStatus.AVAILABLE,
        lockedOrderId: null,
        lockedAt: null,
      },
    });
    if (updated.count !== 1) {
      throw new AppError(ErrorCode.COUPON_UNAVAILABLE, '优惠券释放失败', 409);
    }
  }

  createCoupon(input: CreateCouponInput): Promise<AdminCouponView> {
    const title = input.title.trim();
    if (!title) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '优惠券标题不能为空', 400);
    }
    if (!Number.isSafeInteger(input.thresholdCents) || input.thresholdCents < 1) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '使用门槛必须是正整数分', 400);
    }
    if (
      !Number.isSafeInteger(input.discountCents) ||
      input.discountCents < 1 ||
      input.discountCents >= input.thresholdCents
    ) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '优惠金额必须大于 0 且小于门槛金额', 400);
    }
    if (!Number.isSafeInteger(input.totalQuantity) || input.totalQuantity < 1) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '发放数量必须是正整数', 400);
    }
    if (input.validUntil <= input.validFrom) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '结束时间必须晚于开始时间', 400);
    }

    return this.prisma.coupon
      .create({
        data: {
          title,
          thresholdCents: input.thresholdCents,
          discountCents: input.discountCents,
          totalQuantity: input.totalQuantity,
          validFrom: input.validFrom,
          validUntil: input.validUntil,
          status: PrismaCouponStatus.ACTIVE,
        },
      })
      .then((coupon) => this.toAdminCouponView(coupon, 0));
  }

  async listAdminCoupons(): Promise<AdminCouponView[]> {
    const [coupons, usedCounts] = await Promise.all([
      this.prisma.coupon.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.customerCoupon.groupBy({
        by: ['couponId'],
        where: { status: PrismaCustomerCouponStatus.USED },
        _count: { _all: true },
      }),
    ]);
    const usedByCoupon = new Map(
      usedCounts.map((row) => [row.couponId, row._count._all] as const),
    );
    return coupons.map((coupon) => this.toAdminCouponView(coupon, usedByCoupon.get(coupon.id) ?? 0));
  }

  async updateCouponStatus(couponId: string, status: CouponStatus): Promise<AdminCouponView> {
    const existing = await this.prisma.coupon.findFirst({
      where: { id: couponId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError(ErrorCode.COUPON_NOT_FOUND, '优惠券不存在', 404);
    }
    const coupon = await this.prisma.coupon.update({
      where: { id: couponId },
      data: { status: status as PrismaCouponStatus },
    });
    const usedCount = await this.prisma.customerCoupon.count({
      where: { couponId, status: PrismaCustomerCouponStatus.USED },
    });
    return this.toAdminCouponView(coupon, usedCount);
  }

  async listAvailableCoupons(
    customerId: string,
    now: Date = new Date(),
  ): Promise<AvailableCouponView[]> {
    const coupons = await this.prisma.coupon.findMany({
      where: {
        deletedAt: null,
        status: PrismaCouponStatus.ACTIVE,
        validFrom: { lte: now },
        validUntil: { gte: now },
      },
      orderBy: { createdAt: 'desc' },
    });
    const claimed = await this.prisma.customerCoupon.findMany({
      where: { customerId, couponId: { in: coupons.map((coupon) => coupon.id) } },
      select: { couponId: true },
    });
    const claimedIds = new Set(claimed.map((row) => row.couponId));

    return coupons
      .map((coupon) => ({
        id: coupon.id,
        title: coupon.title,
        thresholdCents: coupon.thresholdCents,
        discountCents: coupon.discountCents,
        totalQuantity: coupon.totalQuantity,
        claimedCount: coupon.claimedCount,
        remainingQuantity: Math.max(0, coupon.totalQuantity - coupon.claimedCount),
        validFrom: coupon.validFrom,
        validUntil: coupon.validUntil,
        status: coupon.status as CouponStatus,
        claimedByMe: claimedIds.has(coupon.id),
      }))
      .filter((coupon) => coupon.remainingQuantity > 0 || coupon.claimedByMe);
  }

  async listMyCoupons(customerId: string, now: Date = new Date()): Promise<CustomerCouponView[]> {
    const rows = await this.prisma.customerCoupon.findMany({
      where: { customerId, coupon: { deletedAt: null } },
      include: customerCouponInclude,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toCustomerCouponView(row, now));
  }

  async claimCoupon(
    customerId: string,
    couponId: string,
    now: Date = new Date(),
  ): Promise<CustomerCouponView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const coupon = await tx.coupon.findFirst({
          where: { id: couponId, deletedAt: null },
        });
        if (!coupon) {
          throw new AppError(ErrorCode.COUPON_NOT_FOUND, '优惠券不存在', 404);
        }
        if (coupon.status !== PrismaCouponStatus.ACTIVE) {
          throw new AppError(ErrorCode.COUPON_UNAVAILABLE, '优惠券已停用', 409);
        }
        if (now < coupon.validFrom) {
          throw new AppError(ErrorCode.COUPON_EXPIRED, '优惠券尚未开始领取', 400);
        }
        if (now > coupon.validUntil) {
          throw new AppError(ErrorCode.COUPON_EXPIRED, '优惠券已过期', 400);
        }

        return this.claimInTransaction(tx, customerId, coupon, true, now);
      });
    } catch (error) {
      this.rethrowDuplicateClaim(error);
    }
  }

  async issueCoupon(
    couponId: string,
    customerId: string,
    now: Date = new Date(),
  ): Promise<CustomerCouponView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const coupon = await tx.coupon.findFirst({
          where: { id: couponId, deletedAt: null },
        });
        if (!coupon) {
          throw new AppError(ErrorCode.COUPON_NOT_FOUND, '优惠券不存在', 404);
        }
        if (coupon.status !== PrismaCouponStatus.ACTIVE) {
          throw new AppError(ErrorCode.COUPON_UNAVAILABLE, '优惠券已停用', 409);
        }
        if (now > coupon.validUntil) {
          throw new AppError(ErrorCode.COUPON_EXPIRED, '优惠券已过期', 400);
        }
        return this.claimInTransaction(tx, customerId, coupon, false, now);
      });
    } catch (error) {
      this.rethrowDuplicateClaim(error);
    }
  }

  private async claimInTransaction(
    tx: Prisma.TransactionClient,
    customerId: string,
    coupon: Prisma.CouponGetPayload<object>,
    checkValidity: boolean,
    now: Date,
  ): Promise<CustomerCouponView> {
    if (checkValidity && (now < coupon.validFrom || now > coupon.validUntil)) {
      throw new AppError(ErrorCode.COUPON_EXPIRED, '优惠券不在领取有效期内', 400);
    }

    const customer = await tx.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });
    if (!customer) {
      throw new AppError(ErrorCode.NOT_FOUND, '顾客不存在', 404);
    }

    const existing = await tx.customerCoupon.findUnique({
      where: { couponId_customerId: { couponId: coupon.id, customerId } },
      select: { id: true },
    });
    if (existing) {
      throw new AppError(ErrorCode.COUPON_ALREADY_CLAIMED, '您已领取过该优惠券', 409);
    }

    const updated = await tx.coupon.updateMany({
      where: {
        id: coupon.id,
        deletedAt: null,
        status: PrismaCouponStatus.ACTIVE,
        claimedCount: { lt: coupon.totalQuantity },
      },
      data: { claimedCount: { increment: 1 } },
    });
    if (updated.count !== 1) {
      throw new AppError(ErrorCode.COUPON_SOLD_OUT, '优惠券已领完', 409);
    }

    const created = await tx.customerCoupon.create({
      data: {
        couponId: coupon.id,
        customerId,
        status: PrismaCustomerCouponStatus.AVAILABLE,
      },
    });
    return this.toCustomerCouponView({ ...created, coupon }, now);
  }

  private rethrowDuplicateClaim(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(ErrorCode.COUPON_ALREADY_CLAIMED, '您已领取过该优惠券', 409);
    }
    throw error;
  }

  private toCustomerCouponView(
    row: CustomerCouponWithCoupon,
    now: Date,
  ): CustomerCouponView {
    return {
      id: row.id,
      couponId: row.couponId,
      title: row.coupon.title,
      thresholdCents: row.coupon.thresholdCents,
      discountCents: row.coupon.discountCents,
      validFrom: row.coupon.validFrom,
      validUntil: row.coupon.validUntil,
      status: row.status as CustomerCouponStatus,
      expired: now > row.coupon.validUntil,
      notStarted: now < row.coupon.validFrom,
      lockedOrderId: row.lockedOrderId,
      usedOrderId: row.usedOrderId,
      createdAt: row.createdAt,
      usedAt: row.usedAt,
    };
  }

  private toAdminCouponView(
    coupon: Prisma.CouponGetPayload<object>,
    usedCount: number,
  ): AdminCouponView {
    return {
      id: coupon.id,
      title: coupon.title,
      thresholdCents: coupon.thresholdCents,
      discountCents: coupon.discountCents,
      totalQuantity: coupon.totalQuantity,
      claimedCount: coupon.claimedCount,
      usedCount,
      validFrom: coupon.validFrom,
      validUntil: coupon.validUntil,
      status: coupon.status as CouponStatus,
      createdAt: coupon.createdAt,
      updatedAt: coupon.updatedAt,
    };
  }
}
