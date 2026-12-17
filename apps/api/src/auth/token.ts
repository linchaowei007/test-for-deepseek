import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError, ErrorCode } from '@supermarket/shared';

export type AuthTokenRole = 'customer' | 'admin';

export interface AuthTokenPayload {
  sub: string;
  role: AuthTokenRole;
  exp: number;
}

export function signAuthToken(payload: AuthTokenPayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function verifyAuthToken(
  token: string,
  secret: string,
  expectedRole: AuthTokenRole,
): AuthTokenPayload {
  const parts = token.split('.');
  if (parts.length !== 2) {
    throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效', 401);
  }

  const [body, signature] = parts as [string, string];
  const expectedSignature = createHmac('sha256', secret).update(body).digest('base64url');
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expectedSignature);
  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效', 401);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效', 401);
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效', 401);
  }

  const payload = parsed as Partial<AuthTokenPayload>;
  if (
    payload.role !== expectedRole ||
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= Date.now()
  ) {
    throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效或已过期', 401);
  }

  return { sub: payload.sub, role: payload.role, exp: payload.exp };
}
