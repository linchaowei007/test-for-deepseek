import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { OrderStatus, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '@supermarket/shared';
import { PricingService } from '../cart/pricing.service';
import { CouponService } from '../coupons/coupon.service';
import { InventoryService } from '../inventory/inventory.service';
import { StorageService } from '../integrations/storage/storage.service';
import { LocalStorageDriver } from '../integrations/storage/local-storage.driver';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { RefundService } from '../refunds/refunds.service';
import { OrdersService } from './orders.service';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const prisma = new PrismaClient();
const prismaService = prisma as unknown as PrismaService;
const inventoryService = new InventoryService(prismaService);
const couponService = new CouponService(prismaService);
const pricingService = new PricingService(
  prismaService,
  couponService,
  new StorageService(new LocalStorageDriver()),
);
const ordersService = new OrdersService(
  prismaService,
  pricingService,
  inventoryService,
  couponService,
);
const wechatPayService = new WechatPayService();
const refundService = new RefundService(prismaService, wechatPayService);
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
    data: { storeId, skuId, stock: 5, reserved: 0 },
  });

  const customer = await prisma.customer.create({
    data: { nickname: `订单链路测试用户-${suffix}` },
  });
  customerId = customer.id;
});

afterAll(async () => {
  if (orderIds.length > 0) {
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
  await prisma.$disconnect();
});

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
    expect(reservedInventory?.stock).toBe(3);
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

  it('rejects paying another customer order and releases stock on cancel', async () => {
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
    expect(releasedInventory?.stock).toBe(3);
    expect(releasedInventory?.reserved).toBe(2);

    try {
      await paymentsService.mockPay(customerId, order.id);
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('INVALID_ORDER_STATUS');
    }
  });
});
