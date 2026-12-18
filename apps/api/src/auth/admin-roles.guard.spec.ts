import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AdminRoles } from './admin-role.decorator';
import { AdminRolesGuard } from './admin-roles.guard';
import type { AdminPrincipal } from './auth.service';

class SampleController {
  @AdminRoles('ADMIN')
  adminOnly(): void {}

  @AdminRoles('ADMIN', 'STAFF')
  staffAllowed(): void {}

  undecorated(): void {}
}

function createContext(
  handler: () => void,
  admin?: AdminPrincipal,
): ExecutionContext {
  const request: { admin?: AdminPrincipal } = {};
  if (admin) {
    request.admin = admin;
  }
  return {
    getHandler: () => handler,
    getClass: () => SampleController,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('AdminRolesGuard', () => {
  const guard = new AdminRolesGuard(new Reflector());
  const admin: AdminPrincipal = { id: 'admin-1', username: 'admin', role: 'ADMIN' };
  const staff: AdminPrincipal = { id: 'staff-1', username: 'staff', role: 'STAFF' };

  it('allows ADMIN on admin-only handlers', () => {
    expect(guard.canActivate(createContext(SampleController.prototype.adminOnly, admin))).toBe(
      true,
    );
  });

  it('rejects STAFF on admin-only handlers with 403 FORBIDDEN', () => {
    expect(() =>
      guard.canActivate(createContext(SampleController.prototype.adminOnly, staff)),
    ).toThrowError(
      expect.objectContaining({
        code: 'FORBIDDEN',
        httpStatus: 403,
      }),
    );
  });

  it('allows STAFF on handlers that explicitly include STAFF', () => {
    expect(
      guard.canActivate(createContext(SampleController.prototype.staffAllowed, staff)),
    ).toBe(true);
  });

  it('fails closed when a handler has no role metadata', () => {
    expect(() =>
      guard.canActivate(createContext(SampleController.prototype.undecorated, admin)),
    ).toThrowError(
      expect.objectContaining({
        code: 'FORBIDDEN',
        httpStatus: 403,
      }),
    );
  });

  it('rejects requests without an authenticated admin principal', () => {
    expect(() =>
      guard.canActivate(createContext(SampleController.prototype.adminOnly)),
    ).toThrowError(
      expect.objectContaining({
        code: 'UNAUTHORIZED',
        httpStatus: 401,
      }),
    );
  });
});
