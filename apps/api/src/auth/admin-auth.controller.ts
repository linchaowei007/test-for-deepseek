import { Body, Controller, Get, Ip, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AdminAuthGuard } from './admin-auth.guard';
import { AuthService, type AdminLoginResult, type AdminPrincipal } from './auth.service';
import { CurrentAdmin } from './current-admin.decorator';

const adminLoginSchema = z.strictObject({
  username: z.string().trim().min(1).max(50),
  password: z.string().min(1).max(200),
});

const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

type AdminLoginDto = z.infer<typeof adminLoginSchema>;
type ChangePasswordDto = z.infer<typeof changePasswordSchema>;

@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  login(
    @Body(new ZodValidationPipe(adminLoginSchema)) body: AdminLoginDto,
    @Ip() ip: string,
  ): Promise<AdminLoginResult> {
    return this.authService.adminLogin(body.username, body.password, ip);
  }

  @Get('me')
  @UseGuards(AdminAuthGuard)
  me(@CurrentAdmin() admin: AdminPrincipal): AdminPrincipal {
    return admin;
  }

  @Post('change-password')
  @UseGuards(AdminAuthGuard)
  changePassword(
    @CurrentAdmin() admin: AdminPrincipal,
    @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePasswordDto,
  ): Promise<{ updated: boolean }> {
    return this.authService.changeAdminPassword(
      admin.id,
      body.currentPassword,
      body.newPassword,
    );
  }
}
