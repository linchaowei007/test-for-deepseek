export const ADMIN_TOKEN_KEY = 'supermarket_admin_token';
export const ADMIN_UNAUTHORIZED_EVENT = 'supermarket:admin-unauthorized';

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function getAdminToken(): string {
  try {
    return getStorage()?.getItem(ADMIN_TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setAdminToken(token: string): void {
  try {
    getStorage()?.setItem(ADMIN_TOKEN_KEY, token);
  } catch {
    // ignore storage failures so the login flow can report the request result
  }
}

export function clearAdminToken(): void {
  try {
    getStorage()?.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // ignore storage failures
  }
}

export function notifyAdminUnauthorized(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ADMIN_UNAUTHORIZED_EVENT));
  }
}
