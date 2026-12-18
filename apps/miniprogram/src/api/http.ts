import Taro from '@tarojs/taro';
import type { ApiResponse } from '@supermarket/shared';

const API_BASE_URL =
  typeof __API_BASE_URL__ !== 'undefined' ? __API_BASE_URL__ : 'http://localhost:3001/api/v1';

const API_ORIGIN = API_BASE_URL.replace(/\/api\/v1\/?$/, '');

export function resolveAssetUrl(url: string | null | undefined): string {
  if (!url) {
    return '';
  }
  if (/^https?:\/\//.test(url)) {
    return url;
  }
  return `${API_ORIGIN}${url}`;
}

const TOKEN_KEY = 'supermarket_customer_token';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions {
  method?: HttpMethod;
  data?: unknown;
  headers?: Record<string, string>;
  auth?: boolean;
}

class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let loginPromise: Promise<string> | null = null;

function readToken(): string {
  try {
    const token = Taro.getStorageSync(TOKEN_KEY);
    return typeof token === 'string' ? token : '';
  } catch {
    return '';
  }
}

function clearToken(): void {
  try {
    Taro.removeStorageSync(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function rawRequest<T>(
  path: string,
  options: RequestOptions,
  token: string,
): Promise<T> {
  const header: Record<string, string> = {
    'Content-Type': 'application/json',
    ...options.headers,
  };
  if (token) {
    header.Authorization = `Bearer ${token}`;
  }

  let response: Taro.request.SuccessCallbackResult<ApiResponse<T>>;
  try {
    response = await Taro.request<ApiResponse<T>>({
      url: `${API_BASE_URL}${path}`,
      method: options.method ?? 'GET',
      data: options.data as Taro.request.Option['data'],
      header,
    });
  } catch {
    throw new Error('网络异常，请确认后端服务已启动');
  }

  const body = response.data;
  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new ApiError(
      response.statusCode,
      body?.message ?? `请求失败（${response.statusCode}）`,
    );
  }
  return body.data;
}

async function devLogin(): Promise<string> {
  if (!loginPromise) {
    loginPromise = rawRequest<{ token: string }>(
      '/auth/dev-login',
      {
        method: 'POST',
        data: { nickname: '小程序用户' },
      },
      '',
    )
      .then((result) => {
        Taro.setStorageSync(TOKEN_KEY, result.token);
        return result.token;
      })
      .finally(() => {
        loginPromise = null;
      });
  }
  return loginPromise;
}

async function ensureToken(): Promise<string> {
  const token = readToken();
  if (token) {
    return token;
  }
  return devLogin();
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const needsAuth = options.auth ?? true;
  let token = needsAuth ? await ensureToken() : readToken();
  try {
    return await rawRequest<T>(path, options, token);
  } catch (error) {
    if (needsAuth && error instanceof ApiError && error.statusCode === 401) {
      clearToken();
      token = await ensureToken();
      return rawRequest<T>(path, options, token);
    }
    throw error;
  }
}

export function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
