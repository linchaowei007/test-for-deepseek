import type { ApiResponse } from '@supermarket/shared';
import { clearAdminToken, getAdminToken, notifyAdminUnauthorized } from '../auth';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
const API_ORIGIN = /^https?:\/\//.test(API_BASE_URL) ? new URL(API_BASE_URL).origin : '';

export function resolveAssetUrl(url: string | null | undefined): string {
  if (!url) {
    return '';
  }
  if (/^https?:\/\//.test(url)) {
    return url;
  }
  return `${API_ORIGIN}${url}`;
}

export interface RequestOptions extends RequestInit {
  auth?: boolean;
}

export async function request<T>(path: string, init?: RequestOptions): Promise<ApiResponse<T>> {
  const { auth = true, headers, ...rest } = init ?? {};
  const token = auth ? getAdminToken() : '';
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const body = (await response.json()) as Partial<ApiResponse<unknown>>;
      if (typeof body.message === 'string' && body.message.length > 0) {
        message = body.message;
      }
    } catch {
      // keep default status message when response body is not JSON
    }
    if (response.status === 401 && auth) {
      clearAdminToken();
      notifyAdminUnauthorized();
    }
    throw new Error(message);
  }

  return (await response.json()) as ApiResponse<T>;
}
