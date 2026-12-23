import { Module } from '@nestjs/common';
import { AdminAccountsController } from './admin-accounts.controller';
import { AdminAccountsService } from './admin-accounts.service';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthGuard } from './admin-auth.guard';
import { AdminRolesGuard } from './admin-roles.guard';
import { AuthController } from './auth.controller';
import { AdminLoginRateLimiter } from './admin-login-rate-limiter';
import { AuthService } from './auth.service';
import { CustomerAuthGuard } from './customer-auth.guard';
import { RedisService } from '../redis/redis.service';

@Module({
  controllers: [AuthController, AdminAuthController, AdminAccountsController],
  providers: [
    {
      provide: AdminLoginRateLimiter,
      useFactory: (redis: RedisService) => new AdminLoginRateLimiter(redis),
      inject: [RedisService],
    },
    AuthService,
    CustomerAuthGuard,
    AdminAuthGuard,
    AdminRolesGuard,
    AdminAccountsService,
  ],
  exports: [AuthService, CustomerAuthGuard, AdminAuthGuard, AdminRolesGuard],
})
export class AuthModule {}
