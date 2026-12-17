import { afterEach, describe, expect, it } from 'vitest';
import {
  ADMIN_SEED_PASSWORD,
  ADMIN_SEED_USERNAME,
  resolveAdminSeedCredentials,
} from './admin-seed';

const originalUsername = process.env.ADMIN_SEED_USERNAME;
const originalPassword = process.env.ADMIN_SEED_PASSWORD;
const originalNodeEnv = process.env.NODE_ENV;

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

describe('admin seed credentials', () => {
  afterEach(() => {
    restoreEnv('ADMIN_SEED_USERNAME', originalUsername);
    restoreEnv('ADMIN_SEED_PASSWORD', originalPassword);
    restoreEnv('NODE_ENV', originalNodeEnv);
  });

  it('reads the initial admin username and password from environment variables', () => {
    process.env.ADMIN_SEED_USERNAME = 'root-admin';
    process.env.ADMIN_SEED_PASSWORD = 'StrongPassword123!';

    expect(resolveAdminSeedCredentials()).toEqual({
      username: 'root-admin',
      password: 'StrongPassword123!',
    });
  });

  it('falls back to development placeholders outside production', () => {
    delete process.env.ADMIN_SEED_USERNAME;
    delete process.env.ADMIN_SEED_PASSWORD;
    process.env.NODE_ENV = 'development';

    expect(resolveAdminSeedCredentials()).toEqual({
      username: ADMIN_SEED_USERNAME,
      password: ADMIN_SEED_PASSWORD,
    });
  });

  it('refuses to seed with missing credentials in production', () => {
    delete process.env.ADMIN_SEED_USERNAME;
    delete process.env.ADMIN_SEED_PASSWORD;
    process.env.NODE_ENV = 'production';

    expect(() => resolveAdminSeedCredentials()).toThrow(/ADMIN_SEED_USERNAME/);
  });
});
