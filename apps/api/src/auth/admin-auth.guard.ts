import { timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import type { Request } from 'express';
import { getDevSecret } from '../common/secrets';

@Injectable()
export class AdminAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '请先登录管理后台', 401);
    }

    const token = Buffer.from(header.slice('Bearer '.length).trim());
    const expected = Buffer.from(getDevSecret('ADMIN_TOKEN', 'dev-admin-token'));
    if (token.length !== expected.length || !timingSafeEqual(token, expected)) {
      throw new AppError(ErrorCode.FORBIDDEN, '无管理员权限', 403);
    }
    return true;
  }
}
