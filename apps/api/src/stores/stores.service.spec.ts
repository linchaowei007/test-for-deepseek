import { describe, expect, it, vi } from 'vitest';
import { AppError } from '@supermarket/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { StoreClock } from './store-clock';
import { StoresService } from './stores.service';

function createPrismaMock() {
  return {
    store: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  };
}

const baseStore = {
  id: 'store-1',
  name: '演示店',
  address: '演示路 1 号',
  latitude: 39.9087,
  longitude: 116.3975,
  deliveryRadiusKm: 3,
  isOpen: true,
  openTime: '08:00',
  closeTime: '22:00',
  createdAt: new Date('2026-12-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z'),
  deletedAt: null,
};

function createClock(iso: string): StoreClock {
  const clock = new StoreClock();
  vi.spyOn(clock, 'now').mockReturnValue(new Date(iso));
  return clock;
}

describe('StoresService business hours', () => {
  it('computes effectiveOpen from manual switch and Shanghai business hours', async () => {
    const prisma = createPrismaMock();
    prisma.store.findMany.mockResolvedValue([baseStore]);
    const service = new StoresService(
      prisma as unknown as PrismaService,
      createClock('2026-12-23T14:00:00Z'), // 22:00 Shanghai, close boundary
    );

    const stores = await service.listPublicStores();
    expect(stores).toHaveLength(1);
    expect(stores[0]).toMatchObject({
      isOpen: true,
      openTime: '08:00',
      closeTime: '22:00',
      effectiveOpen: false,
    });
  });

  it('keeps manual rest override even inside business hours', async () => {
    const prisma = createPrismaMock();
    prisma.store.findFirst.mockResolvedValue({ ...baseStore, isOpen: false });
    const service = new StoresService(
      prisma as unknown as PrismaService,
      createClock('2026-12-23T02:00:00Z'), // 10:00 Shanghai
    );

    const store = await service.getStore('store-1');
    expect(store.isOpen).toBe(false);
    expect(store.effectiveOpen).toBe(false);
  });

  it('rejects invalid business hours before writing', async () => {
    const prisma = createPrismaMock();
    const service = new StoresService(prisma as unknown as PrismaService);

    await expect(
      service.updateStore('store-1', { openTime: '8:00', closeTime: '22:00' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      service.updateStore('store-1', { openTime: '25:00', closeTime: '22:00' }),
    ).rejects.toBeInstanceOf(AppError);
    expect(prisma.store.update).not.toHaveBeenCalled();
  });

  it('persists valid hours and returns computed effectiveOpen', async () => {
    const prisma = createPrismaMock();
    prisma.store.findFirst.mockResolvedValue({ id: 'store-1' });
    prisma.store.update.mockResolvedValue({
      ...baseStore,
      openTime: '22:00',
      closeTime: '02:00',
    });
    const service = new StoresService(
      prisma as unknown as PrismaService,
      createClock('2026-12-23T16:30:00Z'), // 00:30 Shanghai
    );

    const updated = await service.updateStore('store-1', {
      openTime: '22:00',
      closeTime: '02:00',
    });
    expect(prisma.store.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'store-1' },
        data: { openTime: '22:00', closeTime: '02:00' },
      }),
    );
    expect(updated.effectiveOpen).toBe(true);
  });

  it('throws NOT_FOUND when updating a missing store', async () => {
    const prisma = createPrismaMock();
    prisma.store.findFirst.mockResolvedValue(null);
    const service = new StoresService(prisma as unknown as PrismaService);

    await expect(service.updateStore('missing', { isOpen: true })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
