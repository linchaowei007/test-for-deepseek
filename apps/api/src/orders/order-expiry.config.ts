export const DEFAULT_ORDER_PAYMENT_TIMEOUT_MINUTES = 15;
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
