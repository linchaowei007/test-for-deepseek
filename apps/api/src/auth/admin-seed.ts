import type { AdminRole, AdminUser, PrismaClient } from '@prisma/client';
import { hashPassword } from './password';

export const ADMIN_SEED_USERNAME = 'admin';
export const ADMIN_SEED_PASSWORD = 'dev-admin-password';

export interface AdminSeedCredentials {
  username: string;
  password: string;
}

export function resolveAdminSeedCredentials(
  env: NodeJS.ProcessEnv = process.env,
): AdminSeedCredentials {
  const isProduction = env.NODE_ENV === 'production';
  const username =
    env.ADMIN_SEED_USERNAME?.trim() || (isProduction ? '' : ADMIN_SEED_USERNAME);
  const password = env.ADMIN_SEED_PASSWORD || (isProduction ? '' : ADMIN_SEED_PASSWORD);

  if (!username || !password) {
    throw new Error(
      'Missing required environment variables: ADMIN_SEED_USERNAME and ADMIN_SEED_PASSWORD',
    );
  }
  if (password.length < 8) {
    throw new Error('ADMIN_SEED_PASSWORD must be at least 8 characters');
  }
  return { username, password };
}

export async function ensureDefaultAdmin(
  prisma: PrismaClient,
  overrides?: Partial<AdminSeedCredentials>,
): Promise<{ admin: AdminUser; created: boolean }> {
  const envCredentials =
    overrides?.username && overrides?.password ? null : resolveAdminSeedCredentials();
  const username = (overrides?.username ?? envCredentials?.username ?? '').trim();
  const password = overrides?.password ?? envCredentials?.password ?? '';
  if (!username || password.length < 8) {
    throw new Error('Admin seed requires a username and a password of at least 8 characters');
  }

  const existing = await prisma.adminUser.findUnique({ where: { username } });
  if (existing) {
    return { admin: existing, created: false };
  }

  try {
    const admin = await prisma.adminUser.create({
      data: {
        username,
        passwordHash: hashPassword(password),
        role: 'ADMIN' satisfies AdminRole,
        isActive: true,
      },
    });
    return { admin, created: true };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const admin = await prisma.adminUser.findUnique({ where: { username } });
      if (admin) {
        return { admin, created: false };
      }
    }
    throw error;
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}
