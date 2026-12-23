import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AdminRolesGuard } from '../auth/admin-roles.guard';
import type { AdminPrincipal } from '../auth/auth.service';
import { AdminCatalogController } from './admin-catalog.controller';

function mockContext(
  handler: (...args: never[]) => unknown,
  admin?: AdminPrincipal,
): ExecutionContext {
  const request: { admin?: AdminPrincipal } = {};
  if (admin) {
    request.admin = admin;
  }
  return {
    getHandler: () => handler,
    getClass: () => AdminCatalogController,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('category admin permissions', () => {
  const guard = new AdminRolesGuard(new Reflector());
  const admin: AdminPrincipal = { id: 'admin-1', username: 'admin', role: 'ADMIN' };
  const staff: AdminPrincipal = { id: 'staff-1', username: 'staff', role: 'STAFF' };

  const handlers = [
    AdminCatalogController.prototype.listCategories,
    AdminCatalogController.prototype.createCategory,
    AdminCatalogController.prototype.updateCategory,
    AdminCatalogController.prototype.deleteCategory,
  ];

  it('allows ADMIN on all category CRUD endpoints', () => {
    for (const handler of handlers) {
      expect(guard.canActivate(mockContext(handler, admin))).toBe(true);
    }
  });

  it('rejects STAFF on all category CRUD endpoints with 403 FORBIDDEN', () => {
    for (const handler of handlers) {
      expect(() => guard.canActivate(mockContext(handler, staff))).toThrowError(
        expect.objectContaining({ code: 'FORBIDDEN', httpStatus: 403 }),
      );
    }
  });
});
