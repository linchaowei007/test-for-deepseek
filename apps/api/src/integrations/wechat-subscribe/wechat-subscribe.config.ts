export const DEFAULT_WECHAT_SUBSCRIBE_MAX_ATTEMPTS = 3;
export const DEFAULT_WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS = 30;
export const DEFAULT_WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS = 30;
export const WECHAT_SUBSCRIBE_MAX_RETRY_DELAY_MS = 30 * 60 * 1000;
export const WECHAT_SUBSCRIBE_RETRY_BATCH_SIZE = 50;

function parseNonNegativeNumber(raw: string | undefined): number | null {
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function getWechatSubscribeMaxAttempts(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.WECHAT_SUBSCRIBE_MAX_ATTEMPTS?.trim();
  if (!raw || !/^\d+$/.test(raw)) {
    return DEFAULT_WECHAT_SUBSCRIBE_MAX_ATTEMPTS;
  }
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0
    ? value
    : DEFAULT_WECHAT_SUBSCRIBE_MAX_ATTEMPTS;
}

export function getWechatSubscribeRetryDelayMs(env: NodeJS.ProcessEnv = process.env): number {
  const seconds = parseNonNegativeNumber(env.WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS);
  return Math.floor(
    (seconds ?? DEFAULT_WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS) * 1000,
  );
}

export function getWechatSubscribeRetryIntervalMs(
  env: NodeJS.ProcessEnv = process.env,
): number | null {
  const seconds = parseNonNegativeNumber(env.WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS);
  const resolved = seconds ?? DEFAULT_WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS;
  return resolved === 0 ? null : Math.floor(resolved * 1000);
}

export function computeWechatSubscribeNextAttemptAt(
  attempts: number,
  now: Date,
  retryDelayMs: number,
): Date {
  const delayMs = Math.min(
    retryDelayMs * 2 ** Math.max(0, attempts - 1),
    WECHAT_SUBSCRIBE_MAX_RETRY_DELAY_MS,
  );
  return new Date(now.getTime() + delayMs);
}
