import { describe, expect, it } from 'vitest';
import { distanceKm, isWithinDeliveryRange } from './delivery';

describe('delivery range', () => {
  it('returns zero distance for identical points', () => {
    expect(distanceKm(39.9087, 116.3975, 39.9087, 116.3975)).toBe(0);
  });

  it('checks whether an address is inside the store radius', () => {
    const storeLatitude = 39.9087;
    const storeLongitude = 116.3975;
    expect(isWithinDeliveryRange(storeLatitude, storeLongitude, 3, 39.9187, 116.3975)).toBe(true);
    expect(isWithinDeliveryRange(storeLatitude, storeLongitude, 3, 39.9487, 116.3975)).toBe(false);
  });
});
