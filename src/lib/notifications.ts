import type { Database } from '@/types/database';

export type NotificationType = Database['public']['Enums']['notification_type'];

export type NotificationGroup = 'Workspaces' | 'Expenses' | 'Settle up' | 'Budgets';

export type NotificationTypeMeta = { label: string; description: string; group: NotificationGroup };

/** Labels for the preferences page; order is the display order. */
export const NOTIFICATION_TYPES: Record<NotificationType, NotificationTypeMeta> = {
  invitation: {
    label: 'Invitations',
    description: 'Someone invites you to a workspace.',
    group: 'Workspaces',
  },
  join_request: {
    label: 'Join requests',
    description: 'Requests to join a workspace you manage, and answers to your own requests.',
    group: 'Workspaces',
  },
  member_joined: {
    label: 'New members',
    description: 'Someone joins one of your workspaces.',
    group: 'Workspaces',
  },
  member_left: {
    label: 'Members leaving',
    description: 'Someone leaves or is removed, including you.',
    group: 'Workspaces',
  },
  role_changed: {
    label: 'Role changes',
    description: 'Your role in a workspace changes, or ownership passes to you.',
    group: 'Workspaces',
  },
  workspace_updated: {
    label: 'Workspace changes',
    description: 'A workspace you belong to is archived or restored.',
    group: 'Workspaces',
  },
  expense_created: {
    label: 'New expenses',
    description: 'Someone adds an expense you are part of.',
    group: 'Expenses',
  },
  expense_on_behalf: {
    label: 'Paid on your behalf',
    description: 'Someone records an expense as paid by you.',
    group: 'Expenses',
  },
  expense_updated: {
    label: 'Edited expenses',
    description: 'An expense you are part of is changed or restored.',
    group: 'Expenses',
  },
  expense_deleted: {
    label: 'Deleted expenses',
    description: 'An expense you are part of is deleted.',
    group: 'Expenses',
  },
  settlement_recorded: {
    label: 'Settlements',
    description: 'A payment to or from you is recorded, changed or voided.',
    group: 'Settle up',
  },
  budget_threshold: {
    label: 'Budget alerts',
    description: 'A budget crosses one of its alert thresholds.',
    group: 'Budgets',
  },
  budget_exceeded: {
    label: 'Budget exceeded',
    description: 'A budget goes over its limit.',
    group: 'Budgets',
  },
};

export const NOTIFICATION_TYPE_KEYS = Object.keys(NOTIFICATION_TYPES) as NotificationType[];

export function isNotificationType(value: unknown): value is NotificationType {
  return typeof value === 'string' && Object.hasOwn(NOTIFICATION_TYPES, value);
}

export const NOTIFICATION_PAGE_SIZE = 30;

export type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
  workspaceName: string | null;
};

/** Internal links only (mirrors the DB check) – anything else is dropped rather than followed. */
export function safeNotificationLink(link: string | null | undefined): string | null {
  return link && /^\/[^/\\]/.test(link) ? link : null;
}
