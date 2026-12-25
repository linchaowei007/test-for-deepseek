import {
  OrderStatus as PrismaOrderStatus,
  PricingMode,
  Prisma,
  type WechatSubscribeMessage,
} from '@prisma/client';
import { Injectable, Optional } from '@nestjs/common';
import { AppError, ErrorCode, isWithinBusinessHours, type OrderStatus } from '@supermarket/shared';
import { formatFullAddress } from '../addresses/address.util';
import { normalizeItems } from '../cart/pricing';
import { PricingService } from '../cart/pricing.service';
import { CouponService } from '../coupons/coupon.service';
import { CloudPrintService } from '../integrations/cloud-print/cloud-print.service';
import {
  DeliveryService,
  type CreateDeliveryOrderInput,
} from '../integrations/delivery/delivery.service';
import { StorageService } from '../integrations/storage/storage.service';
import { WechatSubscribeService } from '../integrations/wechat-subscribe/wechat-subscribe.service';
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
import { getOrderAutoCompleteMs, getOrderPaymentTimeoutMs } from './order-expiry.config';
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

const orderSubscribeMessageSelect = {
  template: true,
  title: true,
  content: true,
  status: true,
  sentAt: true,
  createdAt: true,
} satisfies Prisma.WechatSubscribeMessageSelect;

const orderDetailInclude = {
  items: { orderBy: { createdAt: 'asc' as const } },
  statusLogs: { orderBy: { createdAt: 'asc' as const } },
  payments: { orderBy: { createdAt: 'asc' as const } },
  refundOrders: {
    orderBy: { createdAt: 'asc' as const },
    include: { evidenceImages: { orderBy: refundEvidenceOrderBy } },
  },
  supplements: { orderBy: { createdAt: 'asc' as const } },
  subscribeMessages: {
    select: orderSubscribeMessageSelect,
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
  },
} satisfies Prisma.OrderInclude;

const pickingSlipOrderInclude = {
  store: true,
  items: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.OrderInclude;

const MAX_PICKING_SLIP_PRINT_ATTEMPTS = 5;

type OrderDetail = Prisma.OrderGetPayload<{ include: typeof orderDetailInclude }>;
type OrderDetailRefund = OrderDetail['refundOrders'][number];
type PickingSlipOrder = Prisma.OrderGetPayload<{ include: typeof pickingSlipOrderInclude }>;
type FulfillmentValidationDb = Pick<
  Prisma.TransactionClient,
  'refundOrder' | 'orderItem' | 'supplementCharge'
>;

export interface PickingSlipItem {
  productName: string;
  skuName: string;
  quantity: number;
  pricingMode: PricingMode;
  unitPriceCents: number;
  estimatedWeightGrams: number | null;
  actualWeightGrams: number | null;
}

export interface PickingSlip {
  storeName: string;
  storeAddress: string;
  orderNo: string;
  createdAt: Date;
  paidAt: Date | null;
  receiverName: string;
  receiverPhone: string;
  addressDetail: string;
  remark: string | null;
  items: PickingSlipItem[];
}

export interface PickingSlipPrintInfo {
  provider: string;
  jobId: string;
  printedAt: Date;
  isReprint: boolean;
  printCount: number;
  reprintCount: number;
}

export interface PickingSlipPrintResult {
  order: OrderDetailView;
  slip: PickingSlip;
  print: PickingSlipPrintInfo;
}

export type OrderDetailView = Omit<OrderDetail, 'refundOrders'> & {
  refundOrders: Array<
    Omit<OrderDetailRefund, 'evidenceImages'> & { evidenceImages: RefundEvidenceImageView[] }
  >;
};

function buildPickingSlip(order: PickingSlipOrder): PickingSlip {
  return {
    storeName: order.store.name,
    storeAddress: order.store.address,
    orderNo: order.orderNo,
    createdAt: order.createdAt,
    paidAt: order.paidAt,
    receiverName: order.receiverName,
    receiverPhone: order.receiverPhone,
    addressDetail: order.addressDetail,
    remark: order.remark,
    items: order.items.map((item) => ({
      productName: item.productName,
      skuName: item.skuName,
      quantity: item.quantity,
      pricingMode: item.pricingMode,
      unitPriceCents: item.unitPriceCents,
      estimatedWeightGrams: item.estimatedWeightGrams,
      actualWeightGrams: item.actualWeightGrams,
    })),
  };
}

function buildPickingSlipContent(slip: PickingSlip): string[] {
  return [
    `门店：${slip.storeName}（${slip.storeAddress}）`,
    `订单号：${slip.orderNo}`,
    `收货人：${slip.receiverName} ${slip.receiverPhone}`,
    `收货地址：${slip.addressDetail}`,
    ...slip.items.map((item) =>
      item.pricingMode === PricingMode.WEIGHT
        ? `${item.productName} ${item.skuName} × ${item.quantity}（称重 ${item.actualWeightGrams ?? item.estimatedWeightGrams ?? 0}g）`
        : `${item.productName} ${item.skuName} × ${item.quantity}`,
    ),
    `备注：${slip.remark || '无'}`,
  ];
}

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
    @Optional() private readonly cloudPrintService: CloudPrintService = new CloudPrintService(),
    @Optional() private readonly deliveryService: DeliveryService = new DeliveryService(),
    @Optional() private readonly wechatSubscribeService?: WechatSubscribeService,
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

  private attachSubscribeMessage(
    order: OrderDetail,
    message: WechatSubscribeMessage | null | undefined,
  ): OrderDetail {
    if (!message) {
      return order;
    }
    const view = {
      template: message.template,
      title: message.title,
      content: message.content,
      status: message.status,
      sentAt: message.sentAt,
      createdAt: message.createdAt,
    };
    const alreadyPresent = order.subscribeMessages.some(
      (existing) =>
        existing.template === view.template &&
        existing.title === view.title &&
        existing.content === view.content &&
        existing.status === view.status &&
        existing.sentAt?.getTime() === view.sentAt?.getTime() &&
        existing.createdAt.getTime() === view.createdAt.getTime(),
    );
    return alreadyPresent
      ? order
      : { ...order, subscribeMessages: [...order.subscribeMessages, view] };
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

  async autoCompleteOrder(
    orderId: string,
    now: Date = new Date(),
    timeoutMs: number | null = getOrderAutoCompleteMs(),
  ): Promise<OrderDetailView | null> {
    if (timeoutMs === null) {
      return null;
    }
    const cutoff = new Date(now.getTime() - timeoutMs);
    const order = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const current = await tx.order.findFirst({
        where: { id: orderId, deletedAt: null },
      });
      if (!current || current.status !== PrismaOrderStatus.DELIVERING) {
        return null;
      }
      const deliveringAt = current.deliveryRequestedAt ?? current.updatedAt;
      if (deliveringAt > cutoff) {
        return null;
      }
      const pendingRefundCount = await tx.refundOrder.count({
        where: { orderId: current.id, status: 'PENDING' },
      });
      if (pendingRefundCount > 0) {
        return null;
      }
      OrderStateMachine.assertTransition(current.status, PrismaOrderStatus.COMPLETED);

      const updated = await tx.order.updateMany({
        where: { id: current.id, status: PrismaOrderStatus.DELIVERING },
        data: { status: PrismaOrderStatus.COMPLETED },
      });
      if (updated.count !== 1) {
        return null;
      }

      await tx.orderStatusLog.create({
        data: {
          orderId: current.id,
          fromStatus: PrismaOrderStatus.DELIVERING,
          toStatus: PrismaOrderStatus.COMPLETED,
          remark: '系统超时自动确认收货',
        },
      });

      return tx.order.findUniqueOrThrow({
        where: { id: current.id },
        include: orderDetailInclude,
      });
    });
    if (!order) {
      return null;
    }
    const notification = await this.wechatSubscribeService?.notifyOrderAutoCompleted({
      orderId: order.id,
      orderNo: order.orderNo,
      customerId: order.customerId,
      completedAt: now,
    });
    return this.withEvidenceImageUrls(this.attachSubscribeMessage(order, notification));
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
      pickingSlipPrintedAt: Date | null;
      pickingSlipReprintCount: number;
      deliveryProvider: string | null;
      deliveryOrderId: string | null;
      waybillNo: string | null;
      courierName: string | null;
      courierPhone: string | null;
      deliveryRequestedAt: Date | null;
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

  async printPickingSlipForAdmin(orderId: string): Promise<PickingSlipPrintResult> {
    for (let attempt = 0; attempt < MAX_PICKING_SLIP_PRINT_ATTEMPTS; attempt += 1) {
      const order = await this.loadOrderForPickingSlip(orderId);
      const isReprint = order.pickingSlipPrintedAt !== null;
      const reprintCount = order.pickingSlipReprintCount + (isReprint ? 1 : 0);
      const printCount = reprintCount + 1;
      const slip = buildPickingSlip(order);
      // 云打印调用放在事务外，避免网络耗时占用订单行锁；以订单号+打印序号保证重试幂等。
      const printed = await this.cloudPrintService.printPickingSlip({
        idempotencyKey: `picking-slip:${order.orderNo}:${printCount}`,
        orderNo: order.orderNo,
        storeName: order.store.name,
        printCount,
        isReprint,
        content: buildPickingSlipContent(slip),
      });

      const finalized = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
        const current = await tx.order.findFirst({
          where: { id: orderId, deletedAt: null },
          select: {
            id: true,
            status: true,
            pickingSlipPrintedAt: true,
            pickingSlipReprintCount: true,
          },
        });
        if (!current) {
          throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
        }
        if (current.status !== PrismaOrderStatus.PICKING) {
          throw new AppError(
            ErrorCode.INVALID_ORDER_STATUS,
            '仅拣货中的订单可打印拣货单',
            409,
          );
        }

        const updated = await tx.order.updateMany({
          where: {
            id: orderId,
            status: PrismaOrderStatus.PICKING,
            pickingSlipPrintedAt: order.pickingSlipPrintedAt,
            pickingSlipReprintCount: order.pickingSlipReprintCount,
          },
          data: {
            pickingSlipPrintedAt: printed.printedAt,
            pickingSlipReprintCount: reprintCount,
          },
        });
        if (updated.count !== 1) {
          return null;
        }
        return tx.order.findUniqueOrThrow({
          where: { id: order.id },
          include: orderDetailInclude,
        });
      });
      if (!finalized) {
        continue;
      }

      return {
        order: this.withEvidenceImageUrls(finalized),
        slip,
        print: {
          provider: printed.provider,
          jobId: printed.jobId,
          printedAt: printed.printedAt,
          isReprint,
          printCount,
          reprintCount,
        },
      };
    }
    throw new AppError(ErrorCode.CONFLICT, '拣货单打印状态已变化，请重试', 409);
  }

  async transitionOrderForAdmin(
    orderId: string,
    toStatus: 'PICKING' | 'DELIVERING' | 'COMPLETED',
  ): Promise<OrderDetailView> {
    const targetStatus = toStatus as PrismaOrderStatus;
    if (targetStatus === PrismaOrderStatus.DELIVERING) {
      return this.shipOrderForAdmin(orderId);
    }

    const order = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const order = await tx.order.findFirst({
        where: { id: orderId, deletedAt: null },
      });
      if (!order) {
        throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
      }

      OrderStateMachine.assertAdminTransition(order.status, targetStatus);
      await this.assertFulfillmentChecks(tx, order.id, targetStatus);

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

  private async shipOrderForAdmin(orderId: string): Promise<OrderDetailView> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, deletedAt: null },
      include: pickingSlipOrderInclude,
    });
    if (!order) {
      throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
    }
    OrderStateMachine.assertAdminTransition(order.status, PrismaOrderStatus.DELIVERING);
    await this.assertFulfillmentChecks(this.prisma, order.id, PrismaOrderStatus.DELIVERING);

    // 配送下单在事务外执行，并以订单号作为幂等键；重试复用同一配送单，不重复占锁。
    const delivery = await this.deliveryService.createDeliveryOrder(
      this.buildDeliveryInput(order),
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const current = await tx.order.findFirst({
        where: { id: orderId, deletedAt: null },
      });
      if (!current) {
        throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
      }

      OrderStateMachine.assertAdminTransition(current.status, PrismaOrderStatus.DELIVERING);
      await this.assertFulfillmentChecks(tx, current.id, PrismaOrderStatus.DELIVERING);

      const result = await tx.order.updateMany({
        where: { id: current.id, status: current.status },
        data: {
          status: PrismaOrderStatus.DELIVERING,
          deliveryProvider: delivery.provider,
          deliveryOrderId: delivery.providerOrderId,
          waybillNo: delivery.waybillNo,
          courierName: delivery.courierName,
          courierPhone: delivery.courierPhone,
          deliveryRequestedAt: delivery.requestedAt,
        },
      });
      if (result.count !== 1) {
        throw new AppError(ErrorCode.INVALID_ORDER_STATUS, '订单状态已变化，请重试', 409);
      }

      await tx.orderStatusLog.create({
        data: {
          orderId: current.id,
          fromStatus: current.status,
          toStatus: PrismaOrderStatus.DELIVERING,
          remark: ADMIN_TRANSITION_REMARKS.DELIVERING ?? null,
        },
      });

      return tx.order.findUniqueOrThrow({
        where: { id: current.id },
        include: orderDetailInclude,
      });
    });
    const notification = await this.wechatSubscribeService?.notifyDeliveryShipped({
      orderId: updated.id,
      orderNo: updated.orderNo,
      customerId: updated.customerId,
      waybillNo: delivery.waybillNo,
      courierName: delivery.courierName,
      courierPhone: delivery.courierPhone,
      deliveryRequestedAt: delivery.requestedAt,
    });
    return this.withEvidenceImageUrls(this.attachSubscribeMessage(updated, notification));
  }

  private async loadOrderForPickingSlip(orderId: string): Promise<PickingSlipOrder> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, deletedAt: null },
      include: pickingSlipOrderInclude,
    });
    if (!order) {
      throw new AppError(ErrorCode.NOT_FOUND, '订单不存在', 404);
    }
    if (order.status !== PrismaOrderStatus.PICKING) {
      throw new AppError(
        ErrorCode.INVALID_ORDER_STATUS,
        '仅拣货中的订单可打印拣货单',
        409,
      );
    }
    return order;
  }

  private async assertFulfillmentChecks(
    db: FulfillmentValidationDb,
    orderId: string,
    targetStatus: PrismaOrderStatus,
  ): Promise<void> {
    const pendingRefundCount = await db.refundOrder.count({
      where: { orderId, status: 'PENDING' },
    });
    if (pendingRefundCount > 0) {
      throw new AppError(ErrorCode.CONFLICT, '订单存在待处理退款，暂不能流转履约状态', 409);
    }

    if (targetStatus !== PrismaOrderStatus.DELIVERING) {
      return;
    }
    const unweighedItem = await db.orderItem.findFirst({
      where: {
        orderId,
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
    const pendingSupplement = await db.supplementCharge.count({
      where: { orderId, status: 'PENDING_PAYMENT' },
    });
    if (pendingSupplement > 0) {
      throw new AppError(
        ErrorCode.INVALID_WEIGHT_RECORD,
        '存在未收取的称重补差，请先完成收款',
        409,
      );
    }
  }

  private buildDeliveryInput(order: PickingSlipOrder): CreateDeliveryOrderInput {
    return {
      idempotencyKey: order.orderNo,
      orderNo: order.orderNo,
      store: {
        name: order.store.name,
        address: order.store.address,
        latitude: order.store.latitude,
        longitude: order.store.longitude,
      },
      receiverName: order.receiverName,
      receiverPhone: order.receiverPhone,
      addressDetail: order.addressDetail,
      latitude: order.latitude,
      longitude: order.longitude,
      remark: order.remark,
      items: order.items.map((item) => ({
        productName: item.productName,
        skuName: item.skuName,
        quantity: item.quantity,
      })),
    };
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
