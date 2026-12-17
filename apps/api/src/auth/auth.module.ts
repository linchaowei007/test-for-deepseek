import { Module } from '@nestjs/common';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthGuard } from './admin-auth.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CustomerAuthGuard } from './customer-auth.guard';

@Module({
  controllers: [AuthController, AdminAuthController],
  providers: [AuthService, CustomerAuthGuard, AdminAuthGuard],
  exports: [AuthService, CustomerAuthGuard, AdminAuthGuard],
})
export class AuthModule {}
