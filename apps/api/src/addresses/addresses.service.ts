import { Injectable } from '@nestjs/common';
import { Address, Prisma } from '@prisma/client';
import { AppError, ErrorCode } from '@supermarket/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateAddressDto, UpdateAddressDto } from './address.schema';
import { formatFullAddress } from './address.util';

export interface AddressView {
  id: string;
  customerId: string;
  receiverName: string;
  receiverPhone: string;
  province: string;
  city: string;
  district: string;
  detail: string;
  fullAddress: string;
  latitude: number;
  longitude: number;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class AddressesService {
  constructor(private readonly prisma: PrismaService) {}

  async listAddresses(customerId: string): Promise<AddressView[]> {
    const rows = await this.prisma.address.findMany({
      where: { customerId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    return rows.map((row) => this.toView(row));
  }

  async getAddress(customerId: string, addressId: string): Promise<AddressView> {
    const row = await this.findOwnedOrThrow(this.prisma, customerId, addressId);
    return this.toView(row);
  }

  async createAddress(
    customerId: string,
    input: CreateAddressDto,
  ): Promise<AddressView> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockCustomer(tx, customerId);
      const existingCount = await tx.address.count({
        where: { customerId, deletedAt: null },
      });
      const shouldBecomeDefault = input.isDefault === true || existingCount === 0;
      if (shouldBecomeDefault) {
        await tx.address.updateMany({
          where: { customerId, deletedAt: null, isDefault: true },
          data: { isDefault: false },
        });
      }
      const created = await tx.address.create({
        data: {
          customerId,
          receiverName: input.receiverName,
          receiverPhone: input.receiverPhone,
          province: input.province,
          city: input.city,
          district: input.district,
          detail: input.detail,
          latitude: input.latitude,
          longitude: input.longitude,
          isDefault: shouldBecomeDefault,
        },
      });
      return this.toView(created);
    });
  }

  async updateAddress(
    customerId: string,
    addressId: string,
    input: UpdateAddressDto,
  ): Promise<AddressView> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockCustomer(tx, customerId);
      const existing = await this.findOwnedOrThrow(tx, customerId, addressId);

      if (existing.isDefault && input.isDefault === false) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          '默认地址不能直接取消，请设置其他默认地址或删除',
          400,
        );
      }

      if (input.isDefault === true) {
        await tx.address.updateMany({
          where: { customerId, deletedAt: null, id: { not: addressId }, isDefault: true },
          data: { isDefault: false },
        });
      }

      const data: Prisma.AddressUpdateInput = {};
      if (input.receiverName !== undefined) data.receiverName = input.receiverName;
      if (input.receiverPhone !== undefined) data.receiverPhone = input.receiverPhone;
      if (input.province !== undefined) data.province = input.province;
      if (input.city !== undefined) data.city = input.city;
      if (input.district !== undefined) data.district = input.district;
      if (input.detail !== undefined) data.detail = input.detail;
      if (input.latitude !== undefined) data.latitude = input.latitude;
      if (input.longitude !== undefined) data.longitude = input.longitude;
      if (input.isDefault !== undefined) data.isDefault = input.isDefault;

      const updated = await tx.address.update({
        where: { id: addressId },
        data,
      });
      return this.toView(updated);
    });
  }

  async setDefaultAddress(customerId: string, addressId: string): Promise<AddressView> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockCustomer(tx, customerId);
      await this.findOwnedOrThrow(tx, customerId, addressId);
      await tx.address.updateMany({
        where: { customerId, deletedAt: null, isDefault: true },
        data: { isDefault: false },
      });
      const updated = await tx.address.update({
        where: { id: addressId },
        data: { isDefault: true },
      });
      return this.toView(updated);
    });
  }

  async deleteAddress(
    customerId: string,
    addressId: string,
    now: Date = new Date(),
  ): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockCustomer(tx, customerId);
      const existing = await this.findOwnedOrThrow(tx, customerId, addressId);
      await tx.address.update({
        where: { id: addressId },
        data: { deletedAt: now, isDefault: false },
      });

      if (existing.isDefault) {
        const replacement = await tx.address.findFirst({
          where: { customerId, deletedAt: null },
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        });
        if (replacement) {
          await tx.address.update({
            where: { id: replacement.id },
            data: { isDefault: true },
          });
        }
      }
      return { id: addressId };
    });
  }

  private async findOwnedOrThrow(
    client: Prisma.TransactionClient | PrismaService,
    customerId: string,
    addressId: string,
  ): Promise<Address> {
    const address = await client.address.findFirst({
      where: { id: addressId, customerId, deletedAt: null },
    });
    if (!address) {
      throw new AppError(ErrorCode.NOT_FOUND, '收货地址不存在', 404);
    }
    return address;
  }

  private async lockCustomer(tx: Prisma.TransactionClient, customerId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`;
  }

  private toView(row: Address): AddressView {
    return {
      id: row.id,
      customerId: row.customerId,
      receiverName: row.receiverName,
      receiverPhone: row.receiverPhone,
      province: row.province,
      city: row.city,
      district: row.district,
      detail: row.detail,
      fullAddress: formatFullAddress(row),
      latitude: row.latitude,
      longitude: row.longitude,
      isDefault: row.isDefault,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
