import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { AdminRole } from '@prisma/client';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AdminRoles } from './admin-role.decorator';
import { AdminRolesGuard } from './admin-roles.guard';
import { AdminAuthGuard } from './admin-auth.guard';
import { AdminAccountsService } from './admin-accounts.service';
import type { AdminPrincipal } from './auth.service';
import { CurrentAdmin } from './current-admin.decorator';

const createAdminAccountSchema = z.strictObject({
  username: z.string().trim().min(1).max(50),
  password: z.string().min(8).max(200),
  role: z.enum(['ADMIN', 'STAFF']).default('STAFF'),
});

type CreateAdminAccountDto = z.infer<typeof createAdminAccountSchema>;

const updateAdminAccountSchema = z
  .strictObject({
    role: z.enum(['ADMIN', 'STAFF']).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => value.role !== undefined || value.isActive !== undefined, {
    message: '至少提供一个需要更新的字段',
  });

type UpdateAdminAccountDto = z.infer<typeof updateAdminAccountSchema>;

const resetAdminPasswordSchema = z.strictObject({
  newPassword: z.string().min(8).max(200),
});

type ResetAdminPasswordDto = z.infer<typeof resetAdminPasswordSchema>;

@Controller('admin/accounts')
@UseGuards(AdminAuthGuard, AdminRolesGuard)
@AdminRoles('ADMIN')
export class AdminAccountsController {
  constructor(private readonly adminAccountsService: AdminAccountsService) {}

  @Get()
  listAccounts(): ReturnType<AdminAccountsService['listAccounts']> {
    return this.adminAccountsService.listAccounts();
  }

  @Post()
  createAccount(
    @Body(new ZodValidationPipe(createAdminAccountSchema)) body: CreateAdminAccountDto,
  ): ReturnType<AdminAccountsService['createAccount']> {
    return this.adminAccountsService.createAccount({
      username: body.username,
      password: body.password,
      role: body.role as AdminRole,
    });
  }

  @Patch(':accountId')
  updateAccount(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param('accountId') accountId: string,
    @Body(new ZodValidationPipe(updateAdminAccountSchema)) body: UpdateAdminAccountDto,
  ): ReturnType<AdminAccountsService['updateAccount']> {
    return this.adminAccountsService.updateAccount(admin.id, accountId, {
      role: body.role as AdminRole | undefined,
      isActive: body.isActive,
    });
  }

  @Post(':accountId/reset-password')
  resetPassword(
    @Param('accountId') accountId: string,
    @Body(new ZodValidationPipe(resetAdminPasswordSchema)) body: ResetAdminPasswordDto,
  ): ReturnType<AdminAccountsService['resetPassword']> {
    return this.adminAccountsService.resetPassword(accountId, body.newPassword);
  }
}
