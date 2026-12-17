import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { getDevSecret } from '../common/secrets';
import { PrismaService } from '../prisma/prisma.service';

interface CustomerTokenPayload {
  sub: string;
  role: 'customer';
  exp: number;
}

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly secret = getDevSecret('AUTH_SECRET', 'dev-auth-secret-change-me');

  constructor(private readonly prisma: PrismaService) {}

  async devLogin(nickname?: string): Promise<{
    token: string;
    customer: { id: string; nickname: string | null };
  }> {
    if (process.env.WECHAT_LOGIN_MOCK !== 'true') {
      throw new AppError(ErrorCode.FORBIDDEN, '开发登录仅在 WECHAT_LOGIN_MOCK=true 时可用', 403);
    }

    const customer = await this.prisma.customer.create({
      data: { nickname: nickname ?? null },
    });

    return {
      token: this.signCustomerToken(customer.id),
      customer: { id: customer.id, nickname: customer.nickname },
    };
  }

  verifyCustomerToken(token: string): string {
    const parts = token.split('.');
    if (parts.length !== 2) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效', 401);
    }

    const [body, signature] = parts as [string, string];
    const expected = createHmac('sha256', this.secret).update(body).digest('base64url');
    const signatureBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (
      signatureBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(signatureBuffer, expectedBuffer)
    ) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效', 401);
    }

    let payload: CustomerTokenPayload;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as CustomerTokenPayload;
    } catch {
      throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效', 401);
    }

    if (
      payload.role !== 'customer' ||
      typeof payload.sub !== 'string' ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now()
    ) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效或已过期', 401);
    }

    return payload.sub;
  }

  private signCustomerToken(customerId: string): string {
    const payload: CustomerTokenPayload = {
      sub: customerId,
      role: 'customer',
      exp: Date.now() + TOKEN_TTL_MS,
    };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = createHmac('sha256', this.secret).update(body).digest('base64url');
    return `${body}.${signature}`;
  }
}
