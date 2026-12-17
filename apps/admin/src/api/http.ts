import type { ApiResponse } from '@supermarket/shared';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
const ADMIN_TOKEN = import.meta.env.VITE_ADMIN_TOKEN ?? 'dev-admin-token';

export async function request<T>(path: string, init?: RequestInit): Promise<ApiResponse<T>> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ADMIN_TOKEN}`,
      ...init?.headers,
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
    throw new Error(message);
  }

  return (await response.json()) as ApiResponse<T>;
}
