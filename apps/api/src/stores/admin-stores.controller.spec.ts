import { describe, expect, it } from 'vitest';
import { updateStoreSchema } from './admin-stores.controller';

describe('updateStoreSchema', () => {
  it('accepts valid business hours including cross-midnight ranges', () => {
    expect(updateStoreSchema.parse({ openTime: '08:00', closeTime: '22:00' })).toEqual({
      openTime: '08:00',
      closeTime: '22:00',
    });
    expect(updateStoreSchema.parse({ openTime: '22:00', closeTime: '02:00' })).toEqual({
      openTime: '22:00',
      closeTime: '02:00',
    });
    expect(updateStoreSchema.parse({ openTime: null, closeTime: null })).toEqual({
      openTime: null,
      closeTime: null,
    });
    expect(updateStoreSchema.parse({ isOpen: false })).toEqual({ isOpen: false });
  });

  it('rejects invalid time formats', () => {
    for (const value of ['8:00', '24:00', '08:60', '08:00:00', '0800', '']) {
      const result = updateStoreSchema.safeParse({ openTime: value, closeTime: '22:00' });
      expect(result.success, value).toBe(false);
    }
  });

  it('rejects partial, identical or empty updates', () => {
    expect(updateStoreSchema.safeParse({ openTime: '08:00' }).success).toBe(false);
    expect(updateStoreSchema.safeParse({ closeTime: '22:00' }).success).toBe(false);
    expect(
      updateStoreSchema.safeParse({ openTime: '08:00', closeTime: '08:00' }).success,
    ).toBe(false);
    expect(
      updateStoreSchema.safeParse({ openTime: null, closeTime: '22:00' }).success,
    ).toBe(false);
    expect(updateStoreSchema.safeParse({}).success).toBe(false);
  });
});
