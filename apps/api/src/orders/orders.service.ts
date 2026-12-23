import { OrderStatus as PrismaOrderStatus, PricingMode, Prisma } from '@prisma/client';
import { Injectable, Optional } from '@nestjs/common';
import { AppError, ErrorCode, isWithinBusinessHours, type OrderStatus } from '@supermarket/shared';
import { formatFullAddress } from '../addresses/address.util';
import { normalizeItems } from '../cart/pricing';
import { PricingService } from '../cart/pricing.service';
import { CouponService } from '../coupons/coupon.service';
import { StorageService } from '../integrations/storage/storage.service';
import { InventoryService } from '../inventory/inventory.service';
import { PrismaService } from '../prisma/prisma.service';
import { CACHE_NAMESPACES, CacheService } from '../redis/cache.service';
import { RateLimitService, type RateLimitWindow } from '../redis/rate-limit.service';
import {
  refundEvidenceOrderBy,
  withRefundEvidenceImageUrls,
  type RefundEvidenceImageView,
} from '../refunds/refund-view';
import { isWithinDeliveryRange } from '../stores/delivery';
import { StoreClock } from '../stores/store-clock';
import { generateOrderNo } from './order-no';
import { OrderStateMachine } from './order-state-machine';
import { getOrderPaymentTimeoutMs } from './order-expiry.config';
import type { CreateOrderDto } from './order.schema';

const ADMIN_TRANSITION_REMARKS: Record<string, string> = {
  PICKING: '开始拣货',
  DELIVERING: '开始配送',
  COMPLETED: '订单完成',
};

const ORDER_CREATE_LIMIT: RateLimitWindow = {
  name: 'minute',
  limit: 10,
  windowMs: 60 * 1000,
};

const orderDetailInclude = {
  items: { orderBy: { createdAt: 'asc' as const } },
  statusLogs: { orderBy: { createdAt: 'asc' as const } },
  payments: { orderBy: { createdAt: 'asc' as const } },
  refundOrders: {
    orderBy: { createdAt: 'asc' as const },
    include: { evidenceImages: { orderBy: refundEvidenceOrderBy } },
  },
  supplements: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.OrderInclude;

type OrderDetail = Prisma.OrderGetPayload<{ include: typeof orderDetailInclude }>;
type OrderDetailRefund = OrderDetail['refundOrders'][number];

export type OrderDetailView = Omit<OrderDetail, 'refundOrders'> & {
  refundOrders: Array<
    Omit<OrderDetailRefund, 'evidenceImages'> & { evidenceImages: RefundEvidenceImageView[] }
  >;
};

interface CancellableOrder {
  id: string;
  storeId: string;
  status: PrismaOrderStatus;
  customerCouponId: string | null;
  items: Array<{ skuId: string; quantity: number }>;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricingService: PricingService,
    private readonly inventoryService: InventoryService,
    private readonly couponService: CouponService,
    private readonly storageService: StorageService,
    private readonly clock: StoreClock = new StoreClock(),
    @Optional() private readonly rateLimitService?: RateLimitService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private async enforceOrderCreateRateLimit(customerId: string): Promise<void> {
    if (!this.rateLimitService) {
      return;
    }
    const result = await this.rateLimitService.consume(`orders:create:${customerId}`, [
      ORDER_CREATE_LIMIT,
    ]);
    if (!result.allowed) {
      throw new AppError(ErrorCode.TOO_MANY_REQUESTS, '下单过于频繁，请稍后再试', 429);
    }
  }

  private async releaseOrderCreateRateLimit(customerId: string): Promise<void> {
    if (!this.rateLimitService) {
      return;
    }
    await this.rateLimitService
      .release(`orders:create:${customerId}`, [ORDER_CREATE_LIMIT])
      .catch(() => undefined);
  }

  private withEvidenceImageUrls(order: OrderDetail): OrderDetailView {
    return {
      ...order,
      refundOrders: order.refundOrders.map((refund) =>
        withRefundEvidenceImageUrls(refund, (objectKey) =>
          this.storageService.getPublicUrl(objectKey),
        ),
      ),
    };
  }

  async createOrder(
    customerId: string,
    idempotencyKey: string,
    input: CreateOrderDto,
  ): Promise<OrderDetailView> {
    const existingOrder = await this.findByCustomerAndKey(customerId, idempotencyKey);
    if (existingOrder) {
      return this.withEvidenceImageUrls(existingOrder);
    }
    await this.enforceOrderCreateRateLimit(customerId);

    try {
      const order = await this.prisma.$transaction(async (tx) => {
        const now = this.clock.now();
        const store = await tx.store.findFirst({
          where: { id: input.storeId, deletedAt: null },
        });
        if (!store) {
          throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
        }
        if (!store.isOpen || !isWithinBusinessHours(store, now)) {
          throw new AppError(ErrorCode.STORE_CLOSED, '门店休息中', 409);
        }
        const address = await this.resolveOrderAddress(tx, customerId, input);
        if (
          !isWithinDeliveryRange(
            store.latitude,
            store.longitude,
            store.deliveryRadiusKm,
            address.latitude,
            address.longitude,
          )
        ) {
          throw new AppError(ErrorCode.OUT_OF_DELIVERY_RANGE, '配送地址超出配送范围', 400);
        }

        const quote = await this.pricingService.quote(input.storeId, input.items, tx);
        const couponPreview = input.customerCouponId
          ? await this.couponService.preview(
              customerId,
              input.customerCouponId,
              quote.totalCents,
              tx,
              now,
            )
          : null;
        const normalizedItems = normalizeItems(input.items);
        await this.inventoryService.reserve(tx, input.storeId, normalizedItems);

        const order = await tx.order.create({
          data: {
            orderNo: generateOrderNo(),
            customerId,
            storeId: input.storeId,
            status: PrismaOrderStatus.PENDING_PAYMENT,
            totalCents: quote.totalCents,
            discountCents: couponPreview?.discountCents ?? 0,
            customerCouponId: couponPreview?.customerCouponId ?? null,
            couponTitle: couponPreview?.title ?? null,
            couponThresholdCents: couponPreview?.thresholdCents ?? null,
            couponDiscountCents: couponPreview?.couponDiscountCents ?? null,
            receiverName: address.receiverName,
            receiverPhone: address.receiverPhone,
            addressDetail: address.detail,
            latitude: address.latitude,
            longitude: address.longitude,
            remark: input.remark ?? null,
            idempotencyKey,
            payExpireAt: new Date(now.getTime() + getOrderPaymentTimeoutMs()),
            items: {
              create: quote.lines.map((line) => ({
                skuId: line.skuId,
                productName: line.productName,
                skuName: line.skuName,
                productImageUrl: line.productImageUrl,
                unitPriceCents: line.unitPriceCents,
                pricingMode: line.pricingMode,
                estimatedWeightGrams: line.estimatedWeightGrams,
                quantity: line.quantity,
                subtotalCents: line.subtotalCents,
              })),
            },
            statusLogs: {
              create: {
                fromStatus: null,
                toStatus: PrismaOrderStatus.PENDING_PAYMENT,
                remark: '创建订单',
              },
            },
          },
          include: orderDetailInclude,
        });

        if (couponPreview) {
          await this.couponService.lockForOrder(tx, {
            customerCouponId: couponPreview.customerCouponId,
            customerId,
            orderId: order.id,
            now,
          });
        }

        return order;
      });
      await this.cache?.invalidate(CACHE_NAMESPACES.catalog);
      return this.withEvidenceImageUrls(order);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const duplicatedOrder = await this.findByCustomerAndKey(customerId, idempotencyKey);
        if (duplicatedOrder) {
          await this.releaseOrderCreateRateLimit(customerId);
          return this.withEvidenceImageUrls(duplicatedOrder);
        }
      }
      throw error;
    }
  }

  listOrders(customerId: string): Promise<
    Array<{
      id: string;
      orderNo: string;
      status: PrismaOrderStatus;
      totalCents: number;
      createdAt: Date;
      items: Array<{
        productName: string;
        skuName: string;
        unitPriceCents: number;
        quantity: number;
        subtotalCents: number;
      }>;
    }>
  > {
    return this.prisma.order.findMany({
      where: { customerId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { items: { orderBy: { createdAt: 'asc' } } },
    });
  }

  async getOrder(customerId: string, orderId: string): Promise<OrderDetailView> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId, deletedAt: null },
      include: orderDetailInclude,
    });
    if (!order) {
      throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
    }
    return this.withEvidenceImageUrls(order);
  }

  async cancelOrder(customerId: string, orderId: string): Promise<OrderDetailView> {
    const order = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, customerId, deletedAt: null },
        include: { items: true },
      });
      if (!order) {
        throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
      }

      const cancelled = await this.cancelInTransaction(
        tx,
        order,
        '用户取消订单',
        new Date(),
      );
      if (!cancelled) {
        throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '订单状态已变化，请重试', 409);
      }

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: orderDetailInclude,
      });
    });
    await this.cache?.invalidate(CACHE_NAMESPACES.catalog);
    return this.withEvidenceImageUrls(order);
  }

  async confirmReceipt(customerId: string, orderId: string): Promise<OrderDetailView> {
    const order = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const current = await tx.order.findFirst({
        where: { id: orderId, customerId, deletedAt: null },
      });
      if (!current) {
        throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
      }
      if (current.status === PrismaOrderStatus.COMPLETED) {
        return tx.order.findUniqueOrThrow({
          where: { id: current.id },
          include: orderDetailInclude,
        });
      }
      if (current.status !== PrismaOrderStatus.DELIVERING) {
        throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '仅配送中的订单可确认收货', 409);
      }
      OrderStateMachine.assertTransition(current.status, PrismaOrderStatus.COMPLETED);

      const pendingRefundCount = await tx.refundOrder.count({
        where: { orderId: current.id, status: 'PENDING' },
      });
      if (pendingRefundCount > 0) {
        throw new AppError(ErrorCode.CONFLICT, '订单存在待处理退款，暂不能确认收货', 409);
      }

      const updated = await tx.order.updateMany({
        where: { id: current.id, status: PrismaOrderStatus.DELIVERING },
        data: { status: PrismaOrderStatus.COMPLETED },
      });
      if (updated.count !== 1) {
        throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '订单状态已变化，请重试', 409);
      }

      await tx.orderStatusLog.create({
        data: {
          orderId: current.id,
          fromStatus: PrismaOrderStatus.DELIVERING,
          toStatus: PrismaOrderStatus.COMPLETED,
          remark: '用户确认收货',
        },
      });

      return tx.order.findUniqueOrThrow({
        where: { id: current.id },
        include: orderDetailInclude,
      });
    });
    return this.withEvidenceImageUrls(order);
  }

  async expireOrder(orderId: string, now: Date = new Date()): Promise<OrderDetailView | null> {
    const order = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, deletedAt: null },
        include: { items: true },
      });
      if (
        !order ||
        order.status !== PrismaOrderStatus.PENDING_PAYMENT ||
        order.payExpireAt > now
      ) {
        return null;
      }

      const cancelled = await this.cancelInTransaction(
        tx,
        order,
        '超时未支付自动取消',
        now,
      );
      if (!cancelled) {
        return null;
      }

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: orderDetailInclude,
      });
    });
    if (!order) {
      return null;
    }
    await this.cache?.invalidate(CACHE_NAMESPACES.catalog);
    return this.withEvidenceImageUrls(order);
  }

  private async cancelInTransaction(
    tx: Prisma.TransactionClient,
    order: CancellableOrder,
    remark: string,
    now: Date,
  ): Promise<boolean> {
    OrderStateMachine.assertTransition(order.status, PrismaOrderStatus.CANCELLED);

    const updated = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data: { status: PrismaOrderStatus.CANCELLED, cancelledAt: now },
    });
    if (updated.count !== 1) {
      return false;
    }

    await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: PrismaOrderStatus.CANCELLED,
        remark,
      },
    });
    await this.inventoryService.release(
      tx,
      order.storeId,
      order.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity })),
    );
    await this.couponService.releaseForOrder(tx, order);
    return true;
  }

  listAllOrders(status?: OrderStatus): Promise<
    Array<{
      id: string;
      orderNo: string;
      status: PrismaOrderStatus;
      totalCents: number;
      receiverName: string;
      receiverPhone: string;
      createdAt: Date;
      paidAt: Date | null;
      items: Array<{
        productName: string;
        skuName: string;
        unitPriceCents: number;
        quantity: number;
        subtotalCents: number;
      }>;
    }>
  > {
    return this.prisma.order.findMany({
      where: {
        deletedAt: null,
        ...(status ? { status: status as PrismaOrderStatus } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: { items: { orderBy: { createdAt: 'asc' } } },
    });
  }

  async getOrderForAdmin(orderId: string): Promise<OrderDetailView> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, deletedAt: null },
      include: orderDetailInclude,
    });
    if (!order) {
      throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
    }
    return this.withEvidenceImageUrls(order);
  }

  async transitionOrderForAdmin(
    orderId: string,
    toStatus: 'PICKING' | 'DELIVERING' | 'COMPLETED',
  ): Promise<OrderDetailView> {
    const targetStatus = toStatus as PrismaOrderStatus;
    const order = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, deletedAt: null },
      });
      if (!order) {
        throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
      }

      OrderStateMachine.assertAdminTransition(order.status, targetStatus);

      const pendingRefundCount = await tx.refundOrder.count({
        where: { orderId: order.id, status: 'PENDING' },
      });
      if (pendingRefundCount > 0) {
        throw new AppError(ErrorCode.CONFLICT, '订单存在待处理退款，暂不能流转履约状态', 409);
      }

      if (targetStatus === PrismaOrderStatus.DELIVERING) {
        const unweighedItem = await tx.orderItem.findFirst({
          where: {
            orderId: order.id,
            pricingMode: PricingMode.WEIGHT,
            actualWeightGrams: null,
          },
          select: { id: true },
        });
        if (unweighedItem) {
          throw new AppError(
            ErrorCode.INVALID_WEIGHT_RECORD,
            '称重商品尚未录入实际重量，无法出库配送',
            409,
          );
        }
        const pendingSupplement = await tx.supplementCharge.count({
          where: { orderId: order.id, status: 'PENDING_PAYMENT' },
        });
        if (pendingSupplement > 0) {
          throw new AppError(
            ErrorCode.INVALID_WEIGHT_RECORD,
            '存在未收取的称重补差，请先完成收款',
            409,
          );
        }
      }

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
          remark: ADMIN_TRANSITION_REMARKS[toStatus] ?? null,
        },
      });

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: orderDetailInclude,
      });
    });
    return this.withEvidenceImageUrls(order);
  }

  private async resolveOrderAddress(
    tx: Prisma.TransactionClient,
    customerId: string,
    input: CreateOrderDto,
  ): Promise<{
    receiverName: string;
    receiverPhone: string;
    detail: string;
    latitude: number;
    longitude: number;
  }> {
    if (input.addressId) {
      const saved = await tx.address.findFirst({
        where: { id: input.addressId, customerId, deletedAt: null },
      });
      if (!saved) {
        throw new AppError(ErrorCode.NOT_FOUND, '收货地址不存在', 404);
      }
      return {
        receiverName: saved.receiverName,
        receiverPhone: saved.receiverPhone,
        detail: formatFullAddress(saved),
        latitude: saved.latitude,
        longitude: saved.longitude,
      };
    }
    if (!input.address) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '请提供收货地址或 addressId', 400);
    }
    return input.address;
  }

  private findByCustomerAndKey(
    customerId: string,
    idempotencyKey: string,
  ): Promise<OrderDetail | null> {
    return this.prisma.order.findUnique({
      where: { customerId_idempotencyKey: { customerId, idempotencyKey } },
      include: orderDetailInclude,
    });
  }
}
