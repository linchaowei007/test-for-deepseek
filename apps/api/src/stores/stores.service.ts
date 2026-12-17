import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface UpdateStoreInput {
  isOpen?: boolean;
  deliveryRadiusKm?: number;
}

@Injectable()
export class StoresService {
  constructor(private readonly prisma: PrismaService) {}

  listPublicStores(): Promise<
    Array<{
      id: string;
      name: string;
      address: string;
      latitude: number;
      longitude: number;
      deliveryRadiusKm: number;
      isOpen: boolean;
    }>
  > {
    return this.prisma.store.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        deliveryRadiusKm: true,
        isOpen: true,
      },
    });
  }

  listStores(): ReturnType<PrismaService['store']['findMany']> {
    return this.prisma.store.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getStore(storeId: string): Promise<{
    id: string;
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    deliveryRadiusKm: number;
    isOpen: boolean;
  }> {
    const store = await this.prisma.store.findFirst({
      where: { id: storeId, deletedAt: null },
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        deliveryRadiusKm: true,
        isOpen: true,
      },
    });
    if (!store) {
      throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
    }
    return store;
  }

  async updateStore(storeId: string, input: UpdateStoreInput): Promise<{
    id: string;
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    deliveryRadiusKm: number;
    isOpen: boolean;
  }> {
    const existing = await this.prisma.store.findFirst({
      where: { id: storeId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
    }

    return this.prisma.store.update({
      where: { id: storeId },
      data: input,
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        deliveryRadiusKm: true,
        isOpen: true,
      },
    });
  }
}
