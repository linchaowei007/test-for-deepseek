import { Injectable, Optional } from '@nestjs/common';
import { AppError, ErrorCode, isStoreOpenAt, isValidBusinessTime } from '@supermarket/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  CACHE_NAMESPACES,
  CacheService,
  STOREFRONT_CACHE_TTL_SECONDS,
} from '../redis/cache.service';
import { StoreClock } from './store-clock';

export interface UpdateStoreInput {
  isOpen?: boolean;
  deliveryRadiusKm?: number;
  openTime?: string | null;
  closeTime?: string | null;
}

interface StoreHoursFields {
  isOpen: boolean;
  openTime: string | null;
  closeTime: string | null;
}

export interface PublicStoreView extends StoreHoursFields {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  deliveryRadiusKm: number;
  effectiveOpen: boolean;
}

type PublicStoreRecord = Omit<PublicStoreView, 'effectiveOpen'>;

const publicStoreSelect = {
  id: true,
  name: true,
  address: true,
  latitude: true,
  longitude: true,
  deliveryRadiusKm: true,
  isOpen: true,
  openTime: true,
  closeTime: true,
} as const;

function validateBusinessHours(input: UpdateStoreInput): void {
  const hasOpenTime = input.openTime !== undefined;
  const hasCloseTime = input.closeTime !== undefined;
  if (!hasOpenTime && !hasCloseTime) {
    return;
  }
  if (hasOpenTime !== hasCloseTime) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '营业开始和结束时间必须同时提供', 400);
  }
  const { openTime, closeTime } = input;
  if (openTime === null && closeTime === null) {
    return;
  }
  if (
    typeof openTime !== 'string' ||
    typeof closeTime !== 'string' ||
    !isValidBusinessTime(openTime) ||
    !isValidBusinessTime(closeTime)
  ) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '营业时间格式必须为 HH:mm', 400);
  }
  if (openTime === closeTime) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '营业开始和结束时间不能相同', 400);
  }
}

@Injectable()
export class StoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: StoreClock = new StoreClock(),
    @Optional() private readonly cache?: CacheService,
  ) {}

  private withEffectiveOpen<T extends StoreHoursFields>(store: T): T & { effectiveOpen: boolean } {
    return {
      ...store,
      effectiveOpen: isStoreOpenAt(store, this.clock.now()),
    };
  }

  private loadPublicStores(): Promise<PublicStoreRecord[]> {
    return this.prisma.store.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: publicStoreSelect,
    });
  }

  async listPublicStores(): Promise<PublicStoreView[]> {
    const stores = this.cache
      ? await this.cache.getOrSet(
          CACHE_NAMESPACES.stores,
          'list',
          STOREFRONT_CACHE_TTL_SECONDS,
          () => this.loadPublicStores(),
        )
      : await this.loadPublicStores();
    return stores.map((store) => this.withEffectiveOpen(store));
  }

  async listStores(): Promise<
    Array<{
      id: string;
      name: string;
      address: string;
      latitude: number;
      longitude: number;
      deliveryRadiusKm: number;
      isOpen: boolean;
      openTime: string | null;
      closeTime: string | null;
      effectiveOpen: boolean;
      createdAt: Date;
      updatedAt: Date;
      deletedAt: Date | null;
    }>
  > {
    const stores = await this.prisma.store.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    return stores.map((store) => this.withEffectiveOpen(store));
  }

  private async loadStore(storeId: string): Promise<PublicStoreRecord> {
    const store = await this.prisma.store.findFirst({
      where: { id: storeId, deletedAt: null },
      select: publicStoreSelect,
    });
    if (!store) {
      throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
    }
    return store;
  }

  async getStore(storeId: string): Promise<PublicStoreView> {
    const store = this.cache
      ? await this.cache.getOrSet(
          CACHE_NAMESPACES.stores,
          `item:${storeId}`,
          STOREFRONT_CACHE_TTL_SECONDS,
          () => this.loadStore(storeId),
        )
      : await this.loadStore(storeId);
    return this.withEffectiveOpen(store);
  }

  async updateStore(storeId: string, input: UpdateStoreInput): Promise<PublicStoreView> {
    validateBusinessHours(input);
    const existing = await this.prisma.store.findFirst({
      where: { id: storeId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
    }

    const store = await this.prisma.store.update({
      where: { id: storeId },
      data: input,
      select: publicStoreSelect,
    });
    await this.cache?.invalidate(CACHE_NAMESPACES.stores);
    await this.cache?.invalidate(CACHE_NAMESPACES.catalog);
    return this.withEffectiveOpen(store);
  }
}
