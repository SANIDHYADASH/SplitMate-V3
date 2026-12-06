import type { Tables } from '@/types/database';

export type WorkspaceRole = 'owner' | 'admin' | 'member';
export type WorkspaceSettings = Pick<
  Tables<'workspace_settings'>,
  | 'members_can_add_guests'
  | 'members_can_edit_any_expense'
  | 'members_can_delete_own_expense'
  | 'members_can_record_settlements'
  | 'members_can_manage_budgets'
  | 'members_can_view_reports'
  | 'members_can_manage_categories'
  | 'admins_can_manage_members'
>;

export type Permission =
  | 'member'
  | 'admin'
  | 'owner'
  | 'add_guests'
  | 'edit_any_expense'
  | 'delete_own_expense'
  | 'record_settlements'
  | 'manage_budgets'
  | 'view_reports'
  | 'manage_categories'
  | 'manage_members';

const MEMBER_FLAGS: Partial<Record<Permission, keyof WorkspaceSettings>> = {
  add_guests: 'members_can_add_guests',
  edit_any_expense: 'members_can_edit_any_expense',
  delete_own_expense: 'members_can_delete_own_expense',
  record_settlements: 'members_can_record_settlements',
  manage_budgets: 'members_can_manage_budgets',
  view_reports: 'members_can_view_reports',
  manage_categories: 'members_can_manage_categories',
};

/** UI mirror of `private.has_permission` – the database remains the authority. */
export function hasPermission(
  role: WorkspaceRole | null,
  settings: WorkspaceSettings | null,
  archived: boolean,
  permission: Permission,
): boolean {
  if (!role) return false;
  if (archived && permission !== 'view_reports') return false;
  if (permission === 'member') return true;
  if (permission === 'owner') return role === 'owner';
  if (role === 'owner') return true;
  if (permission === 'manage_members')
    return role === 'admin' && Boolean(settings?.admins_can_manage_members);
  if (role === 'admin') return true;
  const flag = MEMBER_FLAGS[permission];
  return flag ? Boolean(settings?.[flag]) : false;
}

export type PermissionSet = Record<Permission, boolean>;

export function permissionSet(
  role: WorkspaceRole | null,
  settings: WorkspaceSettings | null,
  archived: boolean,
): PermissionSet {
  const all: Permission[] = [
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
  return Object.fromEntries(all.map((p) => [p, hasPermission(role, settings, archived, p)])) as PermissionSet;
}

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
};
