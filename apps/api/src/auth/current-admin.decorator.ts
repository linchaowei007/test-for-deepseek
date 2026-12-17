import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import type { AdminPrincipal } from './auth.service';

export const CurrentAdmin = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AdminPrincipal => {
    const request = context.switchToHttp().getRequest<{ admin?: AdminPrincipal }>();
    if (!request.admin) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '请先登录管理后台', 401);
    }
    return request.admin;
  },
);
