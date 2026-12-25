import { describe, expect, it } from 'vitest';
import { can } from '../core/auth';
import { ACTIONS, MODULES, SYSTEM_ROLES } from '../core/permissions';
import type { AuthContext } from '../core/types';

const ctx = (roleKey: string) => {
  const role = SYSTEM_ROLES.find((r) => r.key === roleKey)!;
  return { roleKey, permissions: role.permissions } as unknown as AuthContext;
};

describe('RBAC', () => {
  it('defines all 12 system roles with valid modules/actions', () => {
    expect(SYSTEM_ROLES).toHaveLength(12);
    for (const r of SYSTEM_ROLES) for (const [m, acts] of Object.entries(r.permissions ?? {})) {
      expect(MODULES).toContain(m);
      for (const a of acts as string[]) expect(ACTIONS).toContain(a);
    }
  });
  it('super admin can do anything', () => expect(can(ctx('super_admin'), 'payroll', 'approve')).toBe(true));
  it('chef cannot see expenses but can work the kitchen', () => {
    expect(can(ctx('chef'), 'expenses', 'view')).toBe(false);
    expect(can(ctx('chef'), 'kitchen', 'edit')).toBe(true);
  });
  it('cashier cannot approve refunds', () => expect(can(ctx('cashier'), 'orders', 'approve')).toBe(false));
  it('no context means no access', () => expect(can(undefined, 'dashboard', 'view')).toBe(false));
});
