import type { AdminRole } from '@prisma/client';
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError, ErrorCode } from '@supermarket/shared';
import { ADMIN_ROLES_KEY } from './admin-role.decorator';
import type { AdminPrincipal } from './auth.service';

@Injectable()
export class AdminRolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<AdminRole[] | undefined>(
      ADMIN_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles || requiredRoles.length === 0) {
      throw new AppError(ErrorCode.FORBIDDEN, '无权限执行该操作', 403);
    }

    const request = context.switchToHttp().getRequest<{ admin?: AdminPrincipal }>();
    if (!request.admin) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '请先登录管理后台', 401);
    }
    if (!requiredRoles.includes(request.admin.role)) {
      throw new AppError(ErrorCode.FORBIDDEN, '无权限执行该操作', 403);
    }
    return true;
  }
}
