export const DEFAULT_ORDER_PAYMENT_TIMEOUT_MINUTES = 15;
export const DEFAULT_ORDER_AUTO_COMPLETE_HOURS = 24;
export const ORDER_EXPIRY_POLL_INTERVAL_MS = 30_000;
export const ORDER_EXPIRY_BATCH_SIZE = 100;

export function getOrderPaymentTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.ORDER_PAYMENT_TIMEOUT_MINUTES?.trim();
  const minutes = raw ? Number(raw) : DEFAULT_ORDER_PAYMENT_TIMEOUT_MINUTES;
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return DEFAULT_ORDER_PAYMENT_TIMEOUT_MINUTES * 60_000;
  }
  return Math.floor(minutes * 60_000);
}

export function getOrderAutoCompleteMs(
  env: NodeJS.ProcessEnv = process.env,
): number | null {
  const raw = env.ORDER_AUTO_COMPLETE_HOURS?.trim();
  const hours = raw ? Number(raw) : DEFAULT_ORDER_AUTO_COMPLETE_HOURS;
  if (!Number.isFinite(hours) || hours < 0) {
    return DEFAULT_ORDER_AUTO_COMPLETE_HOURS * 60 * 60 * 1000;
  }
  if (hours === 0) {
    return null;
  }
  return Math.floor(hours * 60 * 60 * 1000);
}
