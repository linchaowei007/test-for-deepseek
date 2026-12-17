import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';

export const CurrentCustomer = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<{ customerId?: string }>();
    if (!request.customerId) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '请先登录', 401);
    }
    return request.customerId;
  },
);
