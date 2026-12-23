import { describe, expect, it } from 'vitest';
import {
  formatBusinessHours,
  getShanghaiMinutesOfDay,
  isValidBusinessTime,
  isStoreOpenAt,
  isWithinBusinessHours,
} from './business-hours';

// 2026-12-23T00:00:00Z === 2026-12-23 08:00 Asia/Shanghai
const utc = (iso: string) => new Date(iso);

describe('business hours', () => {
  it('validates HH:mm format', () => {
    expect(isValidBusinessTime('00:00')).toBe(true);
    expect(isValidBusinessTime('23:59')).toBe(true);
    expect(isValidBusinessTime('08:30')).toBe(true);
    expect(isValidBusinessTime('24:00')).toBe(false);
    expect(isValidBusinessTime('8:00')).toBe(false);
    expect(isValidBusinessTime('08:60')).toBe(false);
    expect(isValidBusinessTime('08:00:00')).toBe(false);
  });

  it('converts UTC to Asia/Shanghai minutes of day', () => {
    expect(getShanghaiMinutesOfDay(utc('2026-12-23T00:00:00Z'))).toBe(8 * 60);
    expect(getShanghaiMinutesOfDay(utc('2026-12-23T15:59:00Z'))).toBe(23 * 60 + 59);
    expect(getShanghaiMinutesOfDay(utc('2026-12-23T16:00:00Z'))).toBe(0);
  });

  it('treats empty hours as all day', () => {
    expect(isWithinBusinessHours({ openTime: null, closeTime: null }, utc('2026-12-23T18:00:00Z'))).toBe(
      true,
    );
    expect(isWithinBusinessHours({}, utc('2026-12-23T18:00:00Z'))).toBe(true);
  });

  it('checks same-day hours with open inclusive and close exclusive', () => {
    const hours = { openTime: '08:00', closeTime: '22:00' };
    expect(isWithinBusinessHours(hours, utc('2026-12-23T00:00:00Z'))).toBe(true); // 08:00
    expect(isWithinBusinessHours(hours, utc('2026-12-23T13:59:00Z'))).toBe(true); // 21:59
    expect(isWithinBusinessHours(hours, utc('2026-12-23T14:00:00Z'))).toBe(false); // 22:00
    expect(isWithinBusinessHours(hours, utc('2026-12-22T23:59:00Z'))).toBe(false); // 07:59
  });

  it('supports cross-midnight hours', () => {
    const hours = { openTime: '22:00', closeTime: '02:00' };
    expect(isWithinBusinessHours(hours, utc('2026-12-23T14:00:00Z'))).toBe(true); // 22:00
    expect(isWithinBusinessHours(hours, utc('2026-12-23T15:59:00Z'))).toBe(true); // 23:59
    expect(isWithinBusinessHours(hours, utc('2026-12-23T16:00:00Z'))).toBe(true); // 00:00
    expect(isWithinBusinessHours(hours, utc('2026-12-23T17:59:00Z'))).toBe(true); // 01:59
    expect(isWithinBusinessHours(hours, utc('2026-12-23T18:00:00Z'))).toBe(false); // 02:00
    expect(isWithinBusinessHours(hours, utc('2026-12-23T13:59:00Z'))).toBe(false); // 21:59
  });

  it('lets the manual isOpen switch override business hours', () => {
    const now = utc('2026-12-23T02:00:00Z'); // 10:00 Shanghai
    expect(
      isStoreOpenAt({ isOpen: false, openTime: '08:00', closeTime: '22:00' }, now),
    ).toBe(false);
    expect(
      isStoreOpenAt({ isOpen: true, openTime: '08:00', closeTime: '22:00' }, now),
    ).toBe(true);
    expect(
      isStoreOpenAt({ isOpen: true, openTime: '22:00', closeTime: '02:00' }, now),
    ).toBe(false);
  });

  it('formats business hours for display', () => {
    expect(formatBusinessHours('08:00', '22:00')).toBe('08:00–22:00');
    expect(formatBusinessHours(null, null)).toBe('全天营业');
  });
});
