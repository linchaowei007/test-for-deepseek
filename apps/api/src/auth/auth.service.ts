import type { AdminRole } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { getDevSecret } from '../common/secrets';
import { PrismaService } from '../prisma/prisma.service';
import { verifyPassword } from './password';
import { signAuthToken, verifyAuthToken } from './token';

export interface AdminPrincipal {
  id: string;
  username: string;
  role: AdminRole;
}

export interface AdminLoginResult {
  token: string;
  admin: AdminPrincipal;
  expiresAt: string;
}

const CUSTOMER_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ADMIN_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const ADMIN_LOGIN_ERROR = '用户名或密码错误';

@Injectable()
export class AuthService {
  private readonly customerSecret = getDevSecret('AUTH_SECRET', 'dev-auth-secret-change-me');
  private readonly adminSecret = getDevSecret(
    'ADMIN_AUTH_SECRET',
    'dev-admin-auth-secret-change-me',
  );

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
    return verifyAuthToken(token, this.customerSecret, 'customer').sub;
  }

  async adminLogin(username: string, password: string): Promise<AdminLoginResult> {
    const admin = await this.prisma.adminUser.findUnique({
      where: { username: username.trim() },
    });
    const passwordMatches = admin ? verifyPassword(password, admin.passwordHash) : false;
    if (
      !admin ||
      admin.deletedAt !== null ||
      !admin.isActive ||
      !passwordMatches
    ) {
      throw new AppError(ErrorCode.UNAUTHORIZED, ADMIN_LOGIN_ERROR, 401);
    }

    const exp = Date.now() + ADMIN_TOKEN_TTL_MS;
    return {
      token: signAuthToken({ sub: admin.id, role: 'admin', exp }, this.adminSecret),
      admin: { id: admin.id, username: admin.username, role: admin.role },
      expiresAt: new Date(exp).toISOString(),
    };
  }

  async verifyAdminToken(token: string): Promise<AdminPrincipal> {
    const payload = verifyAuthToken(token, this.adminSecret, 'admin');
    const admin = await this.prisma.adminUser.findFirst({
      where: { id: payload.sub, deletedAt: null, isActive: true },
    });
    if (!admin) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '登录态无效或已过期', 401);
    }
    return { id: admin.id, username: admin.username, role: admin.role };
  }

  private signCustomerToken(customerId: string): string {
    return signAuthToken(
      {
        sub: customerId,
        role: 'customer',
        exp: Date.now() + CUSTOMER_TOKEN_TTL_MS,
      },
      this.customerSecret,
    );
  }
}
