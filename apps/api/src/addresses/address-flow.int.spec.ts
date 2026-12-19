import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PricingService } from '../cart/pricing.service';
import { CouponService } from '../coupons/coupon.service';
import { InventoryService } from '../inventory/inventory.service';
import { LocalStorageDriver } from '../integrations/storage/local-storage.driver';
import { StorageService } from '../integrations/storage/storage.service';
import { TencentMapService } from '../integrations/tencent-map/tencent-map.service';
import { createOrderSchema } from '../orders/order.schema';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { AddressesService } from './addresses.service';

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
const storageService = new StorageService(new LocalStorageDriver());
const pricingService = new PricingService(prismaService, couponService, storageService);
const ordersService = new OrdersService(
  prismaService,
  pricingService,
  inventoryService,
  couponService,
  storageService,
);
const addressesService = new AddressesService(prismaService);

let storeId = '';
let productId = '';
let skuId = '';
let customerId = '';
let otherCustomerId = '';
const customerIds: string[] = [];
const orderIds: string[] = [];
let previousTencentMockFlag: string | undefined;

const inRangeAddress = {
  receiverName: '张三',
  receiverPhone: '13800138000',
  province: '北京市',
  city: '北京市',
  district: '东城区',
  detail: '演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
};

beforeAll(async () => {
  previousTencentMockFlag = process.env.TENCENT_MAP_MOCK;
  process.env.TENCENT_MAP_MOCK = 'true';

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = await prisma.store.create({
    data: {
      name: `地址测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;

  const product = await prisma.product.create({
    data: { name: `地址测试商品-${suffix}` },
  });
  productId = product.id;
  const sku = await prisma.sku.create({
    data: { productId, name: '标准规格', priceCents: 150 },
  });
  skuId = sku.id;
  await prisma.inventory.create({
    data: { storeId, skuId, stock: 10, reserved: 0 },
  });

  const customer = await prisma.customer.create({
    data: { nickname: `地址测试用户-${suffix}` },
  });
  customerId = customer.id;
  customerIds.push(customerId);
  const other = await prisma.customer.create({
    data: { nickname: `地址测试其他用户-${suffix}` },
  });
  otherCustomerId = other.id;
  customerIds.push(otherCustomerId);
});

afterAll(async () => {
  if (orderIds.length > 0) {
    await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (customerIds.length > 0) {
    await prisma.address.deleteMany({ where: { customerId: { in: customerIds } } });
    await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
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
  if (previousTencentMockFlag === undefined) {
    delete process.env.TENCENT_MAP_MOCK;
  } else {
    process.env.TENCENT_MAP_MOCK = previousTencentMockFlag;
  }
  await prisma.$disconnect();
});

let keySeq = 0;
function nextKey(): string {
  keySeq += 1;
  return `address-${Date.now()}-${keySeq}`;
}

describe('Address book (integration)', () => {
  it('supports CRUD with ownership checks and soft delete', async () => {
    const first = await addressesService.createAddress(customerId, inRangeAddress);
    expect(first).toMatchObject({
      receiverName: '张三',
      fullAddress: '北京市东城区演示路 2 号',
      isDefault: true,
    });

    const second = await addressesService.createAddress(customerId, {
      ...inRangeAddress,
      receiverName: '李四',
      detail: '演示路 8 号',
    });
    expect(second.isDefault).toBe(false);

    const list = await addressesService.listAddresses(customerId);
    expect(list.map((item) => item.id)).toEqual([first.id, second.id]);

    await expect(
      addressesService.getAddress(otherCustomerId, first.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      addressesService.updateAddress(otherCustomerId, first.id, { receiverName: '王五' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      addressesService.setDefaultAddress(otherCustomerId, first.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      addressesService.deleteAddress(otherCustomerId, first.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await addressesService.listAddresses(otherCustomerId)).toEqual([]);

    const updated = await addressesService.updateAddress(customerId, second.id, {
      receiverName: '李四改',
      detail: '演示路 9 号',
    });
    expect(updated).toMatchObject({
      receiverName: '李四改',
      detail: '演示路 9 号',
      fullAddress: '北京市东城区演示路 9 号',
    });

    await addressesService.deleteAddress(customerId, second.id);
    await expect(
      addressesService.getAddress(customerId, second.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const deletedRow = await prisma.address.findUniqueOrThrow({ where: { id: second.id } });
    expect(deletedRow.deletedAt).not.toBeNull();
    expect(deletedRow.isDefault).toBe(false);
    expect((await addressesService.listAddresses(customerId)).map((item) => item.id)).toEqual([
      first.id,
    ]);
  });

  it('keeps at most one default address per customer', async () => {
    const first = await addressesService.createAddress(customerId, {
      ...inRangeAddress,
      isDefault: true,
    });
    const second = await addressesService.createAddress(customerId, {
      ...inRangeAddress,
      detail: '演示路 10 号',
      isDefault: true,
    });

    expect(second.isDefault).toBe(true);
    expect(
      (await addressesService.getAddress(customerId, first.id)).isDefault,
    ).toBe(false);

    const third = await addressesService.createAddress(customerId, {
      ...inRangeAddress,
      detail: '演示路 11 号',
      isDefault: false,
    });
    await addressesService.setDefaultAddress(customerId, third.id);
    let defaults = await prisma.address.findMany({
      where: { customerId, deletedAt: null, isDefault: true },
    });
    expect(defaults.map((address) => address.id)).toEqual([third.id]);

    await addressesService.updateAddress(customerId, first.id, { isDefault: true });
    defaults = await prisma.address.findMany({
      where: { customerId, deletedAt: null, isDefault: true },
    });
    expect(defaults.map((address) => address.id)).toEqual([first.id]);
  });

  it('rejects clearing the default flag directly', async () => {
    const customer = await prisma.customer.create({
      data: { nickname: `默认地址用户-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    });
    customerIds.push(customer.id);

    const first = await addressesService.createAddress(customer.id, inRangeAddress);
    const second = await addressesService.createAddress(customer.id, {
      ...inRangeAddress,
      detail: '演示路 20 号',
    });
    expect(first.isDefault).toBe(true);
    expect(second.isDefault).toBe(false);

    await expect(
      addressesService.updateAddress(customer.id, first.id, { isDefault: false }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', httpStatus: 400 });
    expect((await addressesService.getAddress(customer.id, first.id)).isDefault).toBe(true);
  });

  it('promotes the most recently updated remaining address when deleting the default', async () => {
    const customer = await prisma.customer.create({
      data: { nickname: `删除默认用户-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    });
    customerIds.push(customer.id);

    const first = await addressesService.createAddress(customer.id, inRangeAddress);
    const second = await addressesService.createAddress(customer.id, {
      ...inRangeAddress,
      detail: '演示路 21 号',
    });
    const third = await addressesService.createAddress(customer.id, {
      ...inRangeAddress,
      detail: '演示路 22 号',
    });
    await prisma.address.update({
      where: { id: second.id },
      data: { updatedAt: new Date(Date.now() - 60_000) },
    });
    await prisma.address.update({
      where: { id: third.id },
      data: { updatedAt: new Date() },
    });

    await addressesService.deleteAddress(customer.id, first.id);

    expect((await addressesService.getAddress(customer.id, third.id)).isDefault).toBe(true);
    expect((await addressesService.getAddress(customer.id, second.id)).isDefault).toBe(false);
  });

  it('provides a predictable mock reverse geocode result', async () => {
    const tencentMapService = new TencentMapService();
    const result = await tencentMapService.reverseGeocode(39.9097, 116.3975);
    expect(result).toEqual({
      province: '北京市',
      city: '北京市',
      district: '东城区',
      detail: '演示路 2 号',
      formattedAddress: '北京市东城区演示路 2 号',
      latitude: 39.9097,
      longitude: 116.3975,
    });
  });

  it('creates orders from an owned address id and snapshots the resolved address', async () => {
    const address = await addressesService.createAddress(customerId, inRangeAddress);
    const order = await ordersService.createOrder(customerId, nextKey(), {
      storeId,
      items: [{ skuId, quantity: 1 }],
      addressId: address.id,
    });
    orderIds.push(order.id);

    expect(order).toMatchObject({
      receiverName: address.receiverName,
      receiverPhone: address.receiverPhone,
      addressDetail: '北京市东城区演示路 2 号',
      latitude: address.latitude,
      longitude: address.longitude,
    });
  });

  it('rejects out-of-range and soft-deleted addresses when placing orders', async () => {
    const stockBefore = await prisma.inventory.findUniqueOrThrow({
      where: { storeId_skuId: { storeId, skuId } },
    });
    const far = await addressesService.createAddress(customerId, {
      ...inRangeAddress,
      latitude: 40.5,
      longitude: 116.5,
      isDefault: false,
    });
    await expect(
      ordersService.createOrder(customerId, nextKey(), {
        storeId,
        items: [{ skuId, quantity: 1 }],
        addressId: far.id,
      }),
    ).rejects.toMatchObject({ code: 'OUT_OF_DELIVERY_RANGE' });

    const near = await addressesService.createAddress(customerId, {
      ...inRangeAddress,
      detail: '演示路 12 号',
      isDefault: false,
    });
    await addressesService.deleteAddress(customerId, near.id);
    await expect(
      ordersService.createOrder(customerId, nextKey(), {
        storeId,
        items: [{ skuId, quantity: 1 }],
        addressId: near.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const otherAddress = await addressesService.createAddress(otherCustomerId, inRangeAddress);
    await expect(
      ordersService.createOrder(customerId, nextKey(), {
        storeId,
        items: [{ skuId, quantity: 1 }],
        addressId: otherAddress.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const stockAfter = await prisma.inventory.findUniqueOrThrow({
      where: { storeId_skuId: { storeId, skuId } },
    });
    expect(stockAfter.stock).toBe(stockBefore.stock);
    expect(stockAfter.reserved).toBe(stockBefore.reserved);
  });

  it('requires exactly one of address or addressId when creating an order', () => {
    const base = {
      storeId,
      items: [{ skuId, quantity: 1 }],
    };
    expect(createOrderSchema.safeParse(base).success).toBe(false);
    expect(
      createOrderSchema.safeParse({
        ...base,
        address: {
          receiverName: '张三',
          receiverPhone: '13800138000',
          detail: '演示路 2 号',
          latitude: 39.9097,
          longitude: 116.3975,
        },
        addressId: 'some-id',
      }).success,
    ).toBe(false);
  });
});
