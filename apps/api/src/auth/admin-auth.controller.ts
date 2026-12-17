import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AdminAuthGuard } from './admin-auth.guard';
import { AuthService, type AdminLoginResult, type AdminPrincipal } from './auth.service';
import { CurrentAdmin } from './current-admin.decorator';

const adminLoginSchema = z.strictObject({
  username: z.string().trim().min(1).max(50),
  password: z.string().min(1).max(200),
});

type AdminLoginDto = z.infer<typeof adminLoginSchema>;

@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  login(
    @Body(new ZodValidationPipe(adminLoginSchema)) body: AdminLoginDto,
  ): Promise<AdminLoginResult> {
    return this.authService.adminLogin(body.username, body.password);
  }

  @Get('me')
  @UseGuards(AdminAuthGuard)
  me(@CurrentAdmin() admin: AdminPrincipal): AdminPrincipal {
    return admin;
  }
}
