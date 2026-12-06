import { describe, expect, it } from 'vitest';
import { hasPermission, permissionSet, type Permission, type WorkspaceSettings } from '@/lib/permissions';

const ALL_OFF: WorkspaceSettings = {
  members_can_add_guests: false,
  members_can_edit_any_expense: false,
  members_can_delete_own_expense: false,
  members_can_record_settlements: false,
  members_can_manage_budgets: false,
  members_can_view_reports: false,
  members_can_manage_categories: false,
  admins_can_manage_members: false,
};
const ALL_ON: WorkspaceSettings = Object.fromEntries(
  Object.keys(ALL_OFF).map((k) => [k, true]),
) as WorkspaceSettings;

const PERMS: Permission[] = [
  'member',
  'admin',
  'owner',
  'add_guests',
  'edit_any_expense',
  'delete_own_expense',
  'record_settlements',
  'manage_budgets',
  'view_reports',
  'manage_categories',
  'manage_members',
];

describe('hasPermission', () => {
  it('denies everything to non-members', () => {
    for (const p of PERMS) expect(hasPermission(null, ALL_ON, false, p)).toBe(false);
  });

  it('grants the owner everything in an active workspace', () => {
    for (const p of PERMS) expect(hasPermission('owner', ALL_OFF, false, p)).toBe(true);
  });

  it('grants admins everything except owner, and manage_members only when allowed', () => {
    const off = permissionSet('admin', ALL_OFF, false);
    expect(off.owner).toBe(false);
    expect(off.manage_members).toBe(false);
    expect(off.admin).toBe(true);
    expect(off.manage_categories).toBe(true);
    expect(off.edit_any_expense).toBe(true);
    expect(
      permissionSet('admin', { ...ALL_OFF, admins_can_manage_members: true }, false).manage_members,
    ).toBe(true);
  });

  it('gives members only what the settings allow', () => {
    const off = permissionSet('member', ALL_OFF, false);
    expect(off.member).toBe(true);
    expect(PERMS.filter((p) => p !== 'member').every((p) => !off[p])).toBe(true);

    const on = permissionSet('member', ALL_ON, false);
    expect(on.admin).toBe(false);
    expect(on.owner).toBe(false);
    expect(on.manage_members).toBe(false);
    expect(on.add_guests && on.edit_any_expense && on.delete_own_expense && on.record_settlements).toBe(true);
    expect(on.manage_budgets && on.view_reports && on.manage_categories).toBe(true);
  });

  it('maps each member flag to exactly one permission', () => {
    expect(permissionSet('member', { ...ALL_OFF, members_can_manage_budgets: true }, false)).toMatchObject({
      manage_budgets: true,
      manage_categories: false,
      record_settlements: false,
    });
  });

  it('makes archived workspaces read-only for every role (reports stay visible)', () => {
    for (const role of ['owner', 'admin', 'member'] as const) {
      const set = permissionSet(role, ALL_ON, true);
      expect(set.view_reports).toBe(true);
      expect(PERMS.filter((p) => p !== 'view_reports').some((p) => set[p])).toBe(false);
    }
    expect(hasPermission('member', ALL_OFF, true, 'view_reports')).toBe(false);
  });
});
