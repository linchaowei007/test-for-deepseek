export const BUSINESS_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const MINUTES_PER_DAY = 24 * 60;

export interface StoreBusinessHours {
  openTime?: string | null;
  closeTime?: string | null;
}

export interface StoreOpenState extends StoreBusinessHours {
  isOpen: boolean;
}

export function isValidBusinessTime(value: string): boolean {
  return BUSINESS_TIME_PATTERN.test(value);
}

export function parseBusinessTimeToMinutes(value: string): number | null {
  if (!isValidBusinessTime(value)) {
    return null;
  }
  const [hours, minutes] = value.split(':').map(Number);
  return hours! * 60 + minutes!;
}

export function getShanghaiMinutesOfDay(now: Date): number {
  const shifted = now.getTime() + SHANGHAI_OFFSET_MS;
  const minutes = Math.floor(shifted / 60_000) % MINUTES_PER_DAY;
  return (minutes + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

export function isWithinBusinessHours(
  hours: StoreBusinessHours,
  now: Date = new Date(),
): boolean {
  const openTime = hours.openTime ?? null;
  const closeTime = hours.closeTime ?? null;
  if (!openTime || !closeTime) {
    return true;
  }
  const openMinutes = parseBusinessTimeToMinutes(openTime);
  const closeMinutes = parseBusinessTimeToMinutes(closeTime);
  if (openMinutes === null || closeMinutes === null || openMinutes === closeMinutes) {
    return true;
  }
  const current = getShanghaiMinutesOfDay(now);
  if (openMinutes < closeMinutes) {
    return current >= openMinutes && current < closeMinutes;
  }
  return current >= openMinutes || current < closeMinutes;
}

export function isStoreOpenAt(store: StoreOpenState, now: Date = new Date()): boolean {
  return store.isOpen && isWithinBusinessHours(store, now);
}

export function formatBusinessHours(
  openTime: string | null | undefined,
  closeTime: string | null | undefined,
): string {
  if (!openTime || !closeTime) {
    return '全天营业';
  }
  return `${openTime}–${closeTime}`;
}
