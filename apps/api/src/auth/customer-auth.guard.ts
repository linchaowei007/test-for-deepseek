import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import type { Request } from 'express';
import { AuthService } from './auth.service';

type AuthenticatedRequest = Request & { customerId?: string };

@Injectable()
export class CustomerAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError(ErrorCode.UNAUTHORIZED, '请先登录', 401);
    }

    const token = header.slice('Bearer '.length).trim();
    request.customerId = this.authService.verifyCustomerToken(token);
    return true;
  }
}
