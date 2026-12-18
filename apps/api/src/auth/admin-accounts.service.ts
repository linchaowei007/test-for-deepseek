import { Prisma, type AdminRole } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { PrismaService } from '../prisma/prisma.service';
import { hashPassword } from './password';

export interface AdminAccountView {
  id: string;
  username: string;
  role: AdminRole;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAdminAccountInput {
  username: string;
  password: string;
  role: AdminRole;
}

export interface UpdateAdminAccountInput {
  role?: AdminRole;
  isActive?: boolean;
}

const adminAccountSelect = {
  id: true,
  username: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AdminUserSelect;

@Injectable()
export class AdminAccountsService {
  constructor(private readonly prisma: PrismaService) {}

  listAccounts(): Promise<AdminAccountView[]> {
    return this.prisma.adminUser.findMany({
      where: { deletedAt: null },
      select: adminAccountSelect,
      orderBy: { createdAt: 'asc' },
    });
  }

  async createAccount(input: CreateAdminAccountInput): Promise<AdminAccountView> {
    const username = input.username.trim();
    const existing = await this.prisma.adminUser.findUnique({
      where: { username },
      select: { id: true },
    });
    if (existing) {
      throw new AppError(ErrorCode.CONFLICT, '用户名已存在', 409);
    }

    try {
      return await this.prisma.adminUser.create({
        data: {
          username,
          passwordHash: hashPassword(input.password),
          role: input.role,
          isActive: true,
        },
        select: adminAccountSelect,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(ErrorCode.CONFLICT, '用户名已存在', 409);
      }
      throw error;
    }
  }

  async updateAccount(
    currentAdminId: string,
    accountId: string,
    input: UpdateAdminAccountInput,
  ): Promise<AdminAccountView> {
    const target = await this.prisma.adminUser.findFirst({
      where: { id: accountId, deletedAt: null },
      select: { id: true, role: true },
    });
    if (!target) {
      throw new AppError(ErrorCode.NOT_FOUND, '管理员账号不存在', 404);
    }
    if (accountId === currentAdminId) {
      if (input.isActive === false) {
        throw new AppError(ErrorCode.VALIDATION_ERROR, '不能停用自己的账号', 400);
      }
      if (input.role !== undefined && input.role !== target.role) {
        throw new AppError(ErrorCode.VALIDATION_ERROR, '不能修改自己的角色', 400);
      }
    }

    const data: Prisma.AdminUserUpdateInput = {};
    if (input.role !== undefined) {
      data.role = input.role;
    }
    if (input.isActive !== undefined) {
      data.isActive = input.isActive;
    }
    return this.prisma.adminUser.update({
      where: { id: target.id },
      data,
      select: adminAccountSelect,
    });
  }

  async resetPassword(accountId: string, newPassword: string): Promise<{ updated: boolean }> {
    const target = await this.prisma.adminUser.findFirst({
      where: { id: accountId, deletedAt: null },
      select: { id: true },
    });
    if (!target) {
      throw new AppError(ErrorCode.NOT_FOUND, '管理员账号不存在', 404);
    }
    await this.prisma.adminUser.update({
      where: { id: target.id },
      data: { passwordHash: hashPassword(newPassword) },
    });
    return { updated: true };
  }
}
