import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { OrderStatus, PricingMode, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppError } from '@supermarket/shared';
import { PricingService } from '../cart/pricing.service';
import { CouponService } from '../coupons/coupon.service';
import { InventoryService } from '../inventory/inventory.service';
import { CloudPrintService } from '../integrations/cloud-print/cloud-print.service';
import { DeliveryService } from '../integrations/delivery/delivery.service';
import { StorageService } from '../integrations/storage/storage.service';
import { LocalStorageDriver } from '../integrations/storage/local-storage.driver';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../redis/rate-limit.service';
import { RedisService } from '../redis/redis.service';
import { RefundService } from '../refunds/refunds.service';
import { StoreClock } from '../stores/store-clock';
import { OrdersService } from './orders.service';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const prisma = new PrismaClient();
const prismaService = prisma as unknown as PrismaService;
const redisService = new RedisService();
const rateLimitService = new RateLimitService(redisService);
const inventoryService = new InventoryService(prismaService);
const couponService = new CouponService(prismaService);
const storageService = new StorageService(new LocalStorageDriver());
const pricingService = new PricingService(prismaService, couponService, storageService);
const ordersService = new OrdersService(
  prismaService,
  pricingService,
  inventoryService,
  couponService,
  storageService,
);
const wechatPayService = new WechatPayService();
const refundService = new RefundService(
  prismaService,
  wechatPayService,
  storageService,
  rateLimitService,
);
const paymentsService = new PaymentsService(
  prismaService,
  wechatPayService,
  couponService,
  refundService,
);

let storeId = '';
let productId = '';
let skuId = '';
let customerId = '';
const orderIds: string[] = [];

const address = {
  receiverName: '张三',
  receiverPhone: '13800138000',
  detail: '演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
};

beforeAll(async () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = await prisma.store.create({
    data: {
      name: `订单链路测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;

  const product = await prisma.product.create({
    data: { name: `订单链路测试商品-${suffix}` },
  });
  productId = product.id;

  const sku = await prisma.sku.create({
    data: { productId, name: '标准规格', priceCents: 150 },
  });
  skuId = sku.id;

  await prisma.inventory.create({
    data: { storeId, skuId, stock: 50, reserved: 0 },
  });

  const customer = await prisma.customer.create({
    data: { nickname: `订单链路测试用户-${suffix}` },
  });
  customerId = customer.id;
});

afterAll(async () => {
  if (orderIds.length > 0) {
    const refunds = await prisma.refundOrder.findMany({
      where: { orderId: { in: orderIds } },
      select: { id: true },
    });
    if (refunds.length > 0) {
      await prisma.refundEvidenceImage.deleteMany({
        where: { refundOrderId: { in: refunds.map((refund) => refund.id) } },
      });
    }
    await prisma.refundOrder.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.supplementCharge.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (customerId) {
    await prisma.customer.deleteMany({ where: { id: customerId } });
  }
  if (storeId) {
    await prisma.inventory.deleteMany({ where: { storeId } });
  }
  if (skuId) {
    await prisma.sku.deleteMany({ where: { id: skuId } });
  }
  if (productId) {
    await prisma.product.deleteMany({ where: { id: productId } });
  }
  if (storeId) {
    await prisma.store.deleteMany({ where: { id: storeId } });
  }
  await redisService.onModuleDestroy();
  await prisma.$disconnect();
});

async function createPendingOrder(keySuffix: string) {
  const order = await ordersService.createOrder(customerId, `key-${Date.now()}-${keySuffix}`, {
    storeId,
    items: [{ skuId, quantity: 1 }],
    address,
  });
  orderIds.push(order.id);
  return order;
}

async function createDeliveringOrder(keySuffix: string) {
  const order = await createPendingOrder(keySuffix);
  await paymentsService.mockPay(customerId, order.id);
  await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
  await ordersService.transitionOrderForAdmin(order.id, 'DELIVERING');
  return order;
}

describe('Order fulfillment flow (integration)', () => {
  it('creates order, mock pays idempotently and advances through admin transitions', async () => {
    const order = await ordersService.createOrder(customerId, `key-${Date.now()}-a`, {
      storeId,
      items: [{ skuId, quantity: 2 }],
      address,
    });
    orderIds.push(order.id);

    expect(order.status).toBe(OrderStatus.PENDING_PAYMENT);
    expect(order.totalCents).toBe(300);
    expect(order.items).toHaveLength(1);

    const reservedInventory = await prisma.inventory.findUnique({
      where: { storeId_skuId: { storeId, skuId } },
    });
    expect(reservedInventory?.stock).toBe(48);
    expect(reservedInventory?.reserved).toBe(2);

    const paid = await paymentsService.mockPay(customerId, order.id);
    expect(paid).toMatchObject({
      orderNo: order.orderNo,
      status: OrderStatus.PAID,
      idempotent: false,
    });

    const paidAgain = await paymentsService.mockPay(customerId, order.id);
    expect(paidAgain).toMatchObject({
      orderNo: order.orderNo,
      status: OrderStatus.PAID,
      transactionId: paid.transactionId,
      idempotent: true,
    });
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);

    const picking = await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
    expect(picking.status).toBe(OrderStatus.PICKING);
    const delivering = await ordersService.transitionOrderForAdmin(order.id, 'DELIVERING');
    expect(delivering.status).toBe(OrderStatus.DELIVERING);
    expect(delivering).toMatchObject({
      deliveryProvider: 'DELIVERY_MOCK',
      deliveryOrderId: `mock-delivery-${order.orderNo}`,
      courierName: expect.stringMatching(/^Mock 骑手 \d{2}$/),
      courierPhone: expect.stringMatching(/^1380000\d{4}$/),
    });
    expect(delivering.waybillNo).toMatch(/^MOCK[0-9A-F]{16}$/);
    expect(delivering.deliveryRequestedAt).toBeInstanceOf(Date);
    const customerView = await ordersService.getOrder(customerId, order.id);
    expect(customerView).toMatchObject({
      status: OrderStatus.DELIVERING,
      waybillNo: delivering.waybillNo,
      courierName: delivering.courierName,
      courierPhone: delivering.courierPhone,
      deliveryProvider: 'DELIVERY_MOCK',
      deliveryRequestedAt: delivering.deliveryRequestedAt,
    });
    const completed = await ordersService.transitionOrderForAdmin(order.id, 'COMPLETED');
    expect(completed.status).toBe(OrderStatus.COMPLETED);
    expect(completed.statusLogs.map((log) => log.toStatus)).toEqual([
      OrderStatus.PENDING_PAYMENT,
      OrderStatus.PAID,
      OrderStatus.PICKING,
      OrderStatus.DELIVERING,
      OrderStatus.COMPLETED,
    ]);
    expect(completed.statusLogs.at(-1)?.remark).toBe('订单完成');

    await expect(
      ordersService.transitionOrderForAdmin(order.id, 'PICKING'),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });
  });

  it('prints a picking slip for PICKING orders and tracks print time and reprints', async () => {
    const order = await createPendingOrder('picking-slip');
    await expect(
      ordersService.printPickingSlipForAdmin(order.id),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });

    await paymentsService.mockPay(customerId, order.id);
    await expect(
      ordersService.printPickingSlipForAdmin(order.id),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });

    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
    const first = await ordersService.printPickingSlipForAdmin(order.id);
    expect(first.print).toMatchObject({
      provider: 'CLOUD_PRINT_MOCK',
      jobId: `mock-print-${order.orderNo}-1`,
      isReprint: false,
      printCount: 1,
      reprintCount: 0,
    });
    expect(first.print.printedAt).toBeInstanceOf(Date);
    expect(first.order).toMatchObject({
      status: OrderStatus.PICKING,
      pickingSlipReprintCount: 0,
    });
    expect(first.order.pickingSlipPrintedAt).toEqual(first.print.printedAt);
    expect(first.slip).toMatchObject({
      storeName: expect.stringContaining('订单链路测试门店'),
      orderNo: order.orderNo,
      receiverName: '张三',
      receiverPhone: '13800138000',
      addressDetail: '演示路 2 号',
    });
    expect(first.slip.items).toEqual([
      expect.objectContaining({
        productName: expect.stringContaining('订单链路测试商品'),
        skuName: '标准规格',
        quantity: 1,
        pricingMode: PricingMode.PIECE,
      }),
    ]);

    const second = await ordersService.printPickingSlipForAdmin(order.id);
    expect(second.print).toMatchObject({
      provider: 'CLOUD_PRINT_MOCK',
      jobId: `mock-print-${order.orderNo}-2`,
      isReprint: true,
      printCount: 2,
      reprintCount: 1,
    });
    expect(second.order.pickingSlipReprintCount).toBe(1);
    expect(second.order.pickingSlipPrintedAt).toEqual(second.print.printedAt);

    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored.pickingSlipPrintedAt).toEqual(second.print.printedAt);
    expect(stored.pickingSlipReprintCount).toBe(1);

    await ordersService.transitionOrderForAdmin(order.id, 'DELIVERING');
    await expect(
      ordersService.printPickingSlipForAdmin(order.id),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });
  });

  it('serializes concurrent picking slip prints without losing reprint counts', async () => {
    const order = await createPendingOrder('picking-slip-concurrent');
    await paymentsService.mockPay(customerId, order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');

    const results = await Promise.all([
      ordersService.printPickingSlipForAdmin(order.id),
      ordersService.printPickingSlipForAdmin(order.id),
    ]);

    expect(results.map((result) => result.print.jobId).sort()).toEqual([
      `mock-print-${order.orderNo}-1`,
      `mock-print-${order.orderNo}-2`,
    ]);
    expect(results.map((result) => result.print.reprintCount).sort()).toEqual([0, 1]);
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored.status).toBe(OrderStatus.PICKING);
    expect(stored.pickingSlipReprintCount).toBe(1);
    expect(stored.pickingSlipPrintedAt).not.toBeNull();
  });

  it('does not record a print when the cloud print mock is disabled', async () => {
    const order = await createPendingOrder('picking-slip-disabled');
    await paymentsService.mockPay(customerId, order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
    const originalMock = process.env.CLOUD_PRINT_MOCK;
    process.env.CLOUD_PRINT_MOCK = 'false';
    try {
      await expect(
        ordersService.printPickingSlipForAdmin(order.id),
      ).rejects.toMatchObject({
        code: 'CLOUD_PRINT_FAILED',
        httpStatus: 501,
        message: '云打印服务未配置',
      });
    } finally {
      if (originalMock === undefined) {
        delete process.env.CLOUD_PRINT_MOCK;
      } else {
        process.env.CLOUD_PRINT_MOCK = originalMock;
      }
    }

    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored.status).toBe(OrderStatus.PICKING);
    expect(stored.pickingSlipPrintedAt).toBeNull();
    expect(stored.pickingSlipReprintCount).toBe(0);
  });

  it('keeps the order in PICKING without a waybill when delivery dispatch fails', async () => {
    const order = await createPendingOrder('delivery-disabled');
    await paymentsService.mockPay(customerId, order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
    const originalMock = process.env.DELIVERY_MOCK;
    process.env.DELIVERY_MOCK = 'false';
    try {
      await expect(
        ordersService.transitionOrderForAdmin(order.id, 'DELIVERING'),
      ).rejects.toMatchObject({
        code: 'DELIVERY_FAILED',
        httpStatus: 501,
        message: '同城配送服务未配置',
      });
    } finally {
      if (originalMock === undefined) {
        delete process.env.DELIVERY_MOCK;
      } else {
        process.env.DELIVERY_MOCK = originalMock;
      }
    }

    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { statusLogs: { orderBy: { createdAt: 'asc' } } },
    });
    expect(stored).toMatchObject({
      status: OrderStatus.PICKING,
      waybillNo: null,
      deliveryProvider: null,
      deliveryOrderId: null,
      courierName: null,
      courierPhone: null,
      deliveryRequestedAt: null,
    });
    expect(stored.statusLogs.map((log) => log.toStatus)).not.toContain(
      OrderStatus.DELIVERING,
    );
  });

  it('passes orderNo as the delivery idempotency key', async () => {
    const order = await createPendingOrder('delivery-idempotency-key');
    await paymentsService.mockPay(customerId, order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
    const deliveryService = new DeliveryService();
    const createSpy = vi.spyOn(deliveryService, 'createDeliveryOrder');
    const serviceWithDelivery = new OrdersService(
      prismaService,
      pricingService,
      inventoryService,
      couponService,
      storageService,
      new StoreClock(),
      undefined,
      undefined,
      new CloudPrintService(),
      deliveryService,
    );

    const delivering = await serviceWithDelivery.transitionOrderForAdmin(order.id, 'DELIVERING');

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: order.orderNo,
        orderNo: order.orderNo,
      }),
    );
    expect(delivering.waybillNo).toMatch(/^MOCK[0-9A-F]{16}$/);
  });

  it('creates only one waybill when shipping is requested concurrently', async () => {
    const order = await createPendingOrder('delivery-concurrent');
    await paymentsService.mockPay(customerId, order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');

    const results = await Promise.allSettled([
      ordersService.transitionOrderForAdmin(order.id, 'DELIVERING'),
      ordersService.transitionOrderForAdmin(order.id, 'DELIVERING'),
    ]);
    const fulfilled = results.filter(
      (result): result is PromiseFulfilledResult<Awaited<ReturnType<OrdersService['transitionOrderForAdmin']>>> =>
        result.status === 'fulfilled',
    );
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: 'INVALID_ORDER_STATUS' });

    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored.status).toBe(OrderStatus.DELIVERING);
    expect(stored.waybillNo).toBe(fulfilled[0]!.value.waybillNo);
    expect(stored.waybillNo).toMatch(/^MOCK/);
    expect(
      await prisma.orderStatusLog.count({
        where: { orderId: order.id, toStatus: OrderStatus.DELIVERING },
      }),
    ).toBe(1);
  });

  it('rejects paying another customer order and releases stock on cancel', async () => {
    const beforeInventory = await prisma.inventory.findUniqueOrThrow({
      where: { storeId_skuId: { storeId, skuId } },
    });
    const order = await ordersService.createOrder(customerId, `key-${Date.now()}-b`, {
      storeId,
      items: [{ skuId, quantity: 1 }],
      address,
    });
    orderIds.push(order.id);

    const otherCustomer = await prisma.customer.create({
      data: { nickname: '其他用户' },
    });
    try {
      await expect(paymentsService.mockPay(otherCustomer.id, order.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    } finally {
      await prisma.customer.delete({ where: { id: otherCustomer.id } });
    }

    await expect(
      ordersService.transitionOrderForAdmin(order.id, 'PICKING'),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });

    const cancelled = await ordersService.cancelOrder(customerId, order.id);
    expect(cancelled.status).toBe(OrderStatus.CANCELLED);

    const releasedInventory = await prisma.inventory.findUnique({
      where: { storeId_skuId: { storeId, skuId } },
    });
    expect(releasedInventory?.stock).toBe(beforeInventory.stock);
    expect(releasedInventory?.reserved).toBe(beforeInventory.reserved);

    try {
      await paymentsService.mockPay(customerId, order.id);
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('INVALID_ORDER_STATUS');
    }
  });

  it('lets only the owner confirm receipt for a DELIVERING order and logs it once', async () => {
    const order = await createDeliveringOrder('confirm-owner');

    const otherCustomer = await prisma.customer.create({
      data: { nickname: '其他用户' },
    });
    try {
      await expect(ordersService.confirmReceipt(otherCustomer.id, order.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    } finally {
      await prisma.customer.delete({ where: { id: otherCustomer.id } });
    }
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.DELIVERING);

    const completed = await ordersService.confirmReceipt(customerId, order.id);
    expect(completed.status).toBe(OrderStatus.COMPLETED);
    expect(completed.statusLogs.at(-1)).toMatchObject({
      fromStatus: OrderStatus.DELIVERING,
      toStatus: OrderStatus.COMPLETED,
      remark: '用户确认收货',
    });
    const statusLogCount = await prisma.orderStatusLog.count({ where: { orderId: order.id } });

    const repeated = await ordersService.confirmReceipt(customerId, order.id);
    expect(repeated.id).toBe(order.id);
    expect(repeated.status).toBe(OrderStatus.COMPLETED);
    expect(await prisma.orderStatusLog.count({ where: { orderId: order.id } })).toBe(
      statusLogCount,
    );
  });

  it('rejects confirm receipt when the order is not DELIVERING or COMPLETED', async () => {
    const order = await createPendingOrder('confirm-status');
    await expect(ordersService.confirmReceipt(customerId, order.id)).rejects.toMatchObject({
      code: 'INVALID_ORDER_STATUS',
    });

    await paymentsService.mockPay(customerId, order.id);
    await expect(ordersService.confirmReceipt(customerId, order.id)).rejects.toMatchObject({
      code: 'INVALID_ORDER_STATUS',
    });

    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
    await expect(ordersService.confirmReceipt(customerId, order.id)).rejects.toMatchObject({
      code: 'INVALID_ORDER_STATUS',
    });
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.PICKING);
  });

  it('keeps concurrent confirm receipt requests idempotent', async () => {
    const order = await createDeliveringOrder('confirm-concurrent');

    const results = await Promise.allSettled([
      ordersService.confirmReceipt(customerId, order.id),
      ordersService.confirmReceipt(customerId, order.id),
      ordersService.confirmReceipt(customerId, order.id),
    ]);
    const fulfilled = results.filter(
      (result): result is PromiseFulfilledResult<Awaited<ReturnType<OrdersService['confirmReceipt']>>> =>
        result.status === 'fulfilled',
    );
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(3);
    for (const result of fulfilled) {
      expect(result.value.id).toBe(order.id);
      expect(result.value.status).toBe(OrderStatus.COMPLETED);
    }
    expect(rejected).toHaveLength(0);
    expect(
      await prisma.orderStatusLog.count({
        where: { orderId: order.id, toStatus: OrderStatus.COMPLETED },
      }),
    ).toBe(1);
  });

  it('blocks confirm receipt while the order has a pending refund', async () => {
    const order = await createDeliveringOrder('confirm-refund');
    const pending = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '待审核售后',
    });

    await expect(ordersService.confirmReceipt(customerId, order.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.DELIVERING);

    await refundService.rejectRefund(pending.id, '核实不通过');
    const completed = await ordersService.confirmReceipt(customerId, order.id);
    expect(completed.status).toBe(OrderStatus.COMPLETED);
  });

  it('rejects orders outside business hours and respects the manual rest switch', async () => {
    const clock = new StoreClock();
    const nowSpy = vi.spyOn(clock, 'now');
    const serviceWithClock = new OrdersService(
      prismaService,
      pricingService,
      inventoryService,
      couponService,
      storageService,
      clock,
    );
    await prisma.store.update({
      where: { id: storeId },
      data: { isOpen: true, openTime: '08:00', closeTime: '22:00' },
    });
    try {
      nowSpy.mockReturnValue(new Date('2026-12-23T00:00:00Z')); // 08:00 Shanghai, open boundary
      const order = await serviceWithClock.createOrder(
        customerId,
        `key-hours-open-${Date.now()}`,
        { storeId, items: [{ skuId, quantity: 1 }], address },
      );
      orderIds.push(order.id);

      nowSpy.mockReturnValue(new Date('2026-12-23T14:00:00Z')); // 22:00 Shanghai, close boundary
      await expect(
        serviceWithClock.createOrder(customerId, `key-hours-closed-${Date.now()}`, {
          storeId,
          items: [{ skuId, quantity: 1 }],
          address,
        }),
      ).rejects.toMatchObject({ code: 'STORE_CLOSED' });

      nowSpy.mockReturnValue(new Date('2026-12-23T02:00:00Z')); // 10:00 Shanghai
      await prisma.store.update({ where: { id: storeId }, data: { isOpen: false } });
      await expect(
        serviceWithClock.createOrder(customerId, `key-hours-rest-${Date.now()}`, {
          storeId,
          items: [{ skuId, quantity: 1 }],
          address,
        }),
      ).rejects.toMatchObject({ code: 'STORE_CLOSED' });
    } finally {
      await prisma.store.update({
        where: { id: storeId },
        data: { isOpen: true, openTime: null, closeTime: null },
      });
      nowSpy.mockRestore();
    }
  });

  it('rate limits order creation and mock pay per customer', async () => {
    const limitedOrders = new OrdersService(
      prismaService,
      pricingService,
      inventoryService,
      couponService,
      storageService,
      new StoreClock(),
      rateLimitService,
    );
    const limitedPayments = new PaymentsService(
      prismaService,
      wechatPayService,
      couponService,
      refundService,
      rateLimitService,
    );
    const otherCustomer = await prisma.customer.create({
      data: { nickname: '限流隔离用户' },
    });
    try {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await expect(
          limitedOrders.createOrder(customerId, `rate-order-${attempt}-${Date.now()}`, {
            storeId: 'missing-store',
            items: [{ skuId, quantity: 1 }],
            address,
          }),
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      }
      await expect(
        limitedOrders.createOrder(customerId, `rate-order-over-${Date.now()}`, {
          storeId: 'missing-store',
          items: [{ skuId, quantity: 1 }],
          address,
        }),
      ).rejects.toMatchObject({
        code: 'TOO_MANY_REQUESTS',
        httpStatus: 429,
        message: '下单过于频繁，请稍后再试',
      });
      await expect(
        limitedOrders.createOrder(otherCustomer.id, `rate-order-other-${Date.now()}`, {
          storeId: 'missing-store',
          items: [{ skuId, quantity: 1 }],
          address,
        }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });

      for (let attempt = 0; attempt < 10; attempt += 1) {
        await expect(
          limitedPayments.mockPay(customerId, `missing-order-${attempt}`),
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      }
      await expect(limitedPayments.mockPay(customerId, 'missing-order-over')).rejects.toMatchObject(
        {
          code: 'TOO_MANY_REQUESTS',
          httpStatus: 429,
          message: '支付请求过于频繁，请稍后再试',
        },
      );
    } finally {
      await prisma.customer.delete({ where: { id: otherCustomer.id } });
    }
  });

  it('does not consume order quota on idempotent retries', async () => {
    const limitedOrders = new OrdersService(
      prismaService,
      pricingService,
      inventoryService,
      couponService,
      storageService,
      new StoreClock(),
      rateLimitService,
    );
    const idempotentCustomer = await prisma.customer.create({
      data: { nickname: '幂等限流用户' },
    });
    const idempotencyKey = `idempotent-rate-${Date.now()}`;
    let orderId: string | null = null;
    try {
      const [first, concurrentReplay] = await Promise.all([
        limitedOrders.createOrder(idempotentCustomer.id, idempotencyKey, {
          storeId,
          items: [{ skuId, quantity: 1 }],
          address,
        }),
        limitedOrders.createOrder(idempotentCustomer.id, idempotencyKey, {
          storeId,
          items: [{ skuId, quantity: 1 }],
          address,
        }),
      ]);
      orderId = first.id;
      expect(concurrentReplay.id).toBe(first.id);

      for (let attempt = 0; attempt < 12; attempt += 1) {
        const replay = await limitedOrders.createOrder(idempotentCustomer.id, idempotencyKey, {
          storeId,
          items: [{ skuId, quantity: 1 }],
          address,
        });
        expect(replay.id).toBe(first.id);
      }

      const counterKey = `supermarket:ratelimit:orders:create:${idempotentCustomer.id}:minute`;
      expect(await redisService.client.get(counterKey)).toBe('1');

      for (let attempt = 0; attempt < 9; attempt += 1) {
        await expect(
          limitedOrders.createOrder(idempotentCustomer.id, `idem-new-${attempt}-${Date.now()}`, {
            storeId: 'missing-store',
            items: [{ skuId, quantity: 1 }],
            address,
          }),
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      }
      await expect(
        limitedOrders.createOrder(idempotentCustomer.id, `idem-new-over-${Date.now()}`, {
          storeId: 'missing-store',
          items: [{ skuId, quantity: 1 }],
          address,
        }),
      ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS', httpStatus: 429 });
    } finally {
      if (orderId) {
        await ordersService.cancelOrder(idempotentCustomer.id, orderId).catch(() => undefined);
        await prisma.orderStatusLog.deleteMany({ where: { orderId } });
        await prisma.orderItem.deleteMany({ where: { orderId } });
        await prisma.order.deleteMany({ where: { id: orderId } });
      }
      await prisma.customer.deleteMany({ where: { id: idempotentCustomer.id } });
      await redisService.client.del(
        `supermarket:ratelimit:orders:create:${idempotentCustomer.id}:minute`,
      );
    }
  });
});
