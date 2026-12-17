import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import type { Request } from 'express';
import { AuthService, type AdminPrincipal } from './auth.service';

type AuthenticatedAdminRequest = Request & { admin?: AdminPrincipal };

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedAdminRequest>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '请先登录管理后台', 401);
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '请先登录管理后台', 401);
    }
    request.admin = await this.authService.verifyAdminToken(token);
    return true;
  }
}
