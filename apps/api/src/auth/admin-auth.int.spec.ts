import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AdminRole, PrismaClient } from '@prisma/client';
import { PrismaClient as PrismaClientCtor } from '@prisma/client';
import type { ExecutionContext } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { AdminAccountsService } from './admin-accounts.service';
import { AdminLoginRateLimiter } from './admin-login-rate-limiter';
import { ensureDefaultAdmin } from './admin-seed';
import { AdminAuthGuard } from './admin-auth.guard';
import { AuthService } from './auth.service';
import { CustomerAuthGuard } from './customer-auth.guard';
import { hashPassword, verifyPassword } from './password';
import { signAuthToken } from './token';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const prisma = new PrismaClientCtor();
const prismaService = prisma as unknown as PrismaService;
const redisService = new RedisService();

const TEST_CUSTOMER_SECRET = 'test-customer-auth-secret';
const TEST_ADMIN_SECRET = 'test-admin-auth-secret';

const originalEnv = {
  AUTH_SECRET: process.env.AUTH_SECRET,
  ADMIN_AUTH_SECRET: process.env.ADMIN_AUTH_SECRET,
  WECHAT_LOGIN_MOCK: process.env.WECHAT_LOGIN_MOCK,
  NODE_ENV: process.env.NODE_ENV,
};

let authService: AuthService;
let accountsService: AdminAccountsService;
let adminGuard: AdminAuthGuard;
let customerGuard: CustomerAuthGuard;

const adminIds: string[] = [];
const customerIds: string[] = [];

interface TestRequest {
  headers: { authorization?: string };
  admin?: { id: string; username: string; role: AdminRole };
  customerId?: string;
}

function mockContext(token?: string): { request: TestRequest; context: ExecutionContext } {
  const request: TestRequest = { headers: {} };
  if (token !== undefined) {
    request.headers.authorization = `Bearer ${token}`;
  }
  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
  return { request, context };
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

async function createAdmin(options: {
  username: string;
  password?: string;
  role?: AdminRole;
  isActive?: boolean;
  deletedAt?: Date | null;
}) {
  const admin = await prisma.adminUser.create({
    data: {
      username: options.username,
      passwordHash: hashPassword(options.password ?? 'AdminPass123!'),
      role: options.role ?? 'ADMIN',
      isActive: options.isActive ?? true,
      deletedAt: options.deletedAt ?? null,
    },
  });
  adminIds.push(admin.id);
  return admin;
}

beforeAll(() => {
  process.env.AUTH_SECRET = TEST_CUSTOMER_SECRET;
  process.env.ADMIN_AUTH_SECRET = TEST_ADMIN_SECRET;
  process.env.WECHAT_LOGIN_MOCK = 'true';
  authService = new AuthService(prismaService, new AdminLoginRateLimiter(redisService));
  accountsService = new AdminAccountsService(prismaService);
  adminGuard = new AdminAuthGuard(authService);
  customerGuard = new CustomerAuthGuard(authService);
});

afterAll(async () => {
  if (adminIds.length > 0) {
    await prisma.adminUser.deleteMany({ where: { id: { in: adminIds } } });
  }
  if (customerIds.length > 0) {
    await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
  }
  restoreEnv('AUTH_SECRET', originalEnv.AUTH_SECRET);
  restoreEnv('ADMIN_AUTH_SECRET', originalEnv.ADMIN_AUTH_SECRET);
  restoreEnv('WECHAT_LOGIN_MOCK', originalEnv.WECHAT_LOGIN_MOCK);
  restoreEnv('NODE_ENV', originalEnv.NODE_ENV);
  await redisService.onModuleDestroy();
  await prisma.$disconnect();
});

describe('Admin authentication (integration)', () => {
  it('logs in with valid credentials and returns a verifiable admin token', async () => {
    const username = `admin-login-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const password = 'AdminPass123!';
    const admin = await createAdmin({ username, password, role: 'ADMIN' });
    const before = Date.now();

    const result = await authService.adminLogin(username, password);

    expect(result.admin).toEqual({ id: admin.id, username, role: 'ADMIN' });
    expect(result.token).toContain('.');
    const expiresAt = Date.parse(result.expiresAt);
    expect(expiresAt).toBeGreaterThan(before + 11.9 * 60 * 60 * 1000);
    expect(expiresAt).toBeLessThanOrEqual(before + 12 * 60 * 60 * 1000 + 1000);
    await expect(authService.verifyAdminToken(result.token)).resolves.toEqual(result.admin);
  });

  it('rejects a wrong password and an unknown username with the same error', async () => {
    const username = `admin-wrong-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await createAdmin({ username, password: 'AdminPass123!' });

    await expect(authService.adminLogin(username, 'wrong-password')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
      message: '用户名或密码错误',
    });
    await expect(
      authService.adminLogin(`missing-${username}`, 'AdminPass123!'),
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
      message: '用户名或密码错误',
    });
  });

  it('rejects a disabled admin account', async () => {
    const username = `admin-disabled-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await createAdmin({ username, password: 'AdminPass123!', isActive: false });

    await expect(authService.adminLogin(username, 'AdminPass123!')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
      message: '用户名或密码错误',
    });
  });

  it('rejects a soft-deleted admin account', async () => {
    const username = `admin-deleted-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await createAdmin({ username, password: 'AdminPass123!', deletedAt: new Date() });

    await expect(authService.adminLogin(username, 'AdminPass123!')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
      message: '用户名或密码错误',
    });
  });

  it('attaches the admin principal for a valid admin token', async () => {
    const username = `admin-guard-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const admin = await createAdmin({ username, password: 'AdminPass123!', role: 'STAFF' });
    const { token } = await authService.adminLogin(username, 'AdminPass123!');
    const { request, context } = mockContext(token);

    await expect(adminGuard.canActivate(context)).resolves.toBe(true);
    expect(request.admin).toEqual({ id: admin.id, username, role: 'STAFF' });
  });

  it('rejects a customer token on an admin endpoint', async () => {
    const nickname = `customer-for-admin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const login = await authService.devLogin(nickname);
    customerIds.push(login.customer.id);
    const { context } = mockContext(login.token);

    await expect(adminGuard.canActivate(context)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
    });
    expect(() => authService.verifyCustomerToken(login.token)).not.toThrow();
  });

  it('rejects an admin token on a customer endpoint', async () => {
    const username = `admin-for-customer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await createAdmin({ username, password: 'AdminPass123!' });
    const { token } = await authService.adminLogin(username, 'AdminPass123!');
    const { context } = mockContext(token);

    let thrown: unknown;
    try {
      customerGuard.canActivate(context);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
    });
    await expect(authService.verifyAdminToken(token)).resolves.toMatchObject({ username });
  });

  it('rejects the removed static dev admin token', async () => {
    const { context } = mockContext('dev-admin-token');

    await expect(adminGuard.canActivate(context)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
    });
  });

  it('rejects an expired admin token', async () => {
    const username = `admin-expired-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const admin = await createAdmin({ username, password: 'AdminPass123!' });
    const expiredToken = signAuthToken(
      { sub: admin.id, role: 'admin', exp: Date.now() - 1_000 },
      TEST_ADMIN_SECRET,
    );
    const { context } = mockContext(expiredToken);

    await expect(adminGuard.canActivate(context)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
    });
  });

  it('rejects an issued admin token after the account is disabled', async () => {
    const username = `admin-revoked-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const admin = await createAdmin({ username, password: 'AdminPass123!' });
    const { token } = await authService.adminLogin(username, 'AdminPass123!');
    await prisma.adminUser.update({ where: { id: admin.id }, data: { isActive: false } });
    const { context } = mockContext(token);

    await expect(adminGuard.canActivate(context)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
    });
  });

  it('rejects a token signed with a different secret even if the payload says admin', async () => {
    const username = `admin-wrong-secret-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const admin = await createAdmin({ username, password: 'AdminPass123!' });
    const forgedToken = signAuthToken(
      { sub: admin.id, role: 'admin', exp: Date.now() + 60_000 },
      TEST_CUSTOMER_SECRET,
    );
    const { context } = mockContext(forgedToken);

    await expect(adminGuard.canActivate(context)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      httpStatus: 401,
    });
  });

  it('creates the default admin once when the seed runs repeatedly', async () => {
    const username = `seed-idempotent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const first = await ensureDefaultAdmin(prisma as unknown as PrismaClient, {
      username,
      password: 'SeedPassword123!',
    });
    adminIds.push(first.admin.id);
    const second = await ensureDefaultAdmin(prisma as unknown as PrismaClient, {
      username,
      password: 'ChangedPassword456!',
    });

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.admin.id).toBe(first.admin.id);
    expect(first.admin).toMatchObject({ username, role: 'ADMIN', isActive: true });
    expect(first.admin.passwordHash).not.toContain('SeedPassword123!');
    expect(verifyPassword('SeedPassword123!', second.admin.passwordHash)).toBe(true);
    expect(verifyPassword('ChangedPassword456!', second.admin.passwordHash)).toBe(false);
    expect(await prisma.adminUser.count({ where: { username } })).toBe(1);
  });

  it('rejects an unknown username only after performing the scrypt check', async () => {
    const started = performance.now();

    await expect(
      authService.adminLogin(
        `missing-timing-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        'AdminPass123!',
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    expect(performance.now() - started).toBeGreaterThan(5);
  });

  it('locks a username and client address after repeated failed logins', async () => {
    const username = `admin-ratelimit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await createAdmin({ username, password: 'AdminPass123!' });
    const ip = '203.0.113.10';

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(authService.adminLogin(username, 'wrong-password', ip)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
        httpStatus: 401,
      });
    }
    await expect(authService.adminLogin(username, 'AdminPass123!', ip)).rejects.toMatchObject({
      code: 'TOO_MANY_REQUESTS',
      httpStatus: 429,
      message: '登录失败次数过多，请稍后再试',
    });
    await expect(
      authService.adminLogin(username, 'AdminPass123!', '203.0.113.11'),
    ).resolves.toMatchObject({ admin: { username } });
  });

  it('resets the failed login counter after a successful login', async () => {
    const username = `admin-ratelimit-reset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await createAdmin({ username, password: 'AdminPass123!' });
    const ip = '198.51.100.20';

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(authService.adminLogin(username, 'wrong-password', ip)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
    }
    await expect(authService.adminLogin(username, 'AdminPass123!', ip)).resolves.toMatchObject({
      admin: { username },
    });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(authService.adminLogin(username, 'wrong-password', ip)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
    }
  });

  it('changes the admin password only after verifying the current password', async () => {
    const username = `admin-change-password-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const admin = await createAdmin({ username, password: 'AdminPass123!' });

    await expect(
      authService.changeAdminPassword(admin.id, 'WrongPassword123!', 'NewPassword456!'),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      httpStatus: 400,
      message: '当前密码不正确',
    });

    await expect(
      authService.changeAdminPassword(admin.id, 'AdminPass123!', 'NewPassword456!'),
    ).resolves.toEqual({ updated: true });
    await expect(authService.adminLogin(username, 'AdminPass123!')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(authService.adminLogin(username, 'NewPassword456!')).resolves.toMatchObject({
      admin: { id: admin.id, username },
    });

    await expect(
      authService.changeAdminPassword(admin.id, 'NewPassword456!', 'NewPassword456!'),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      httpStatus: 400,
      message: '新密码不能与当前密码相同',
    });
  });

  it('lists, creates, updates and resets admin accounts without exposing password hashes', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const rootUsername = `accounts-root-${suffix}`;
    const root = await createAdmin({ username: rootUsername, password: 'AdminPass123!' });
    const deleted = await createAdmin({
      username: `accounts-deleted-${suffix}`,
      deletedAt: new Date(),
    });

    const created = await accountsService.createAccount({
      username: `accounts-staff-${suffix}`,
      password: 'StaffPass123!',
      role: 'STAFF',
    });
    adminIds.push(created.id);
    expect(created).toMatchObject({
      username: `accounts-staff-${suffix}`,
      role: 'STAFF',
      isActive: true,
    });
    expect('passwordHash' in created).toBe(false);
    await expect(
      accountsService.createAccount({
        username: `accounts-staff-${suffix}`,
        password: 'AnotherPass123!',
        role: 'STAFF',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', httpStatus: 409 });

    const listed = await accountsService.listAccounts();
    expect(listed.some((account) => account.id === created.id)).toBe(true);
    expect(listed.some((account) => account.id === deleted.id)).toBe(false);
    expect(listed.every((account) => !('passwordHash' in account))).toBe(true);

    await expect(
      accountsService.updateAccount(root.id, root.id, { isActive: false }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', httpStatus: 400 });
    await expect(
      accountsService.updateAccount(root.id, root.id, { role: 'STAFF' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', httpStatus: 400 });

    const promoted = await accountsService.updateAccount(root.id, created.id, { role: 'ADMIN' });
    expect(promoted.role).toBe('ADMIN');
    const disabled = await accountsService.updateAccount(root.id, created.id, {
      isActive: false,
    });
    expect(disabled.isActive).toBe(false);
    await expect(
      authService.adminLogin(created.username, 'StaffPass123!'),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    await accountsService.updateAccount(root.id, created.id, { isActive: true });
    await expect(
      accountsService.resetPassword(created.id, 'ResetPass789!'),
    ).resolves.toEqual({ updated: true });
    await expect(
      authService.adminLogin(created.username, 'StaffPass123!'),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      authService.adminLogin(created.username, 'ResetPass789!'),
    ).resolves.toMatchObject({ admin: { id: created.id, role: 'ADMIN' } });
  });

  it('enforces the unique username constraint at the database level', async () => {
    const username = `seed-unique-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const admin = await createAdmin({ username, password: 'AdminPass123!' });

    await expect(
      prisma.adminUser.create({
        data: {
          username,
          passwordHash: hashPassword('AnotherPass123!'),
          role: 'STAFF',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(admin.username).toBe(username);
  });
});
