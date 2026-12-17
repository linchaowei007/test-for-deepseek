import type { OrderStatus } from '@supermarket/shared';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: '待支付',
  PAID: '已支付',
  PICKING: '拣货中',
  DELIVERING: '配送中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REFUNDING: '退款中',
  REFUNDED: '已退款',
};

export function orderStatusLabel(status: OrderStatus): string {
  return ORDER_STATUS_LABELS[status] ?? status;
}

export function formatDateTime(value: string | null): string {
  if (!value) {
    return '-';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const shanghai = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = (part: number): string => String(part).padStart(2, '0');
  return [
    shanghai.getUTCFullYear(),
    pad(shanghai.getUTCMonth() + 1),
    pad(shanghai.getUTCDate()),
  ].join('-') + ` ${pad(shanghai.getUTCHours())}:${pad(shanghai.getUTCMinutes())}`;
}

export function formatCountdown(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (part: number): string => String(part).padStart(2, '0');
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

export function centsToYuanInput(cents: number): string {
  const safe = Math.max(0, Math.trunc(cents));
  return `${Math.floor(safe / 100)}.${String(safe % 100).padStart(2, '0')}`;
}

export function parseYuanToCents(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [yuanPart, fenPart = ''] = trimmed.split('.');
  const cents = Number(yuanPart) * 100 + Number(fenPart.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}
