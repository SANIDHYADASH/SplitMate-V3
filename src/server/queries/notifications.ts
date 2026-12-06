import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireUserId } from '@/lib/auth/session';
import {
  NOTIFICATION_PAGE_SIZE,
  safeNotificationLink,
  type NotificationItem,
  type NotificationType,
} from '@/lib/notifications';
import { throwQueryError } from '@/server/queries/workspaces';

export const getUnreadNotificationCount = cache(async (): Promise<number> => {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('read_at', null);
  if (error) throwQueryError('notifications', error);
  return count ?? 0;
});

export async function listNotifications(options: {
  unreadOnly: boolean;
  page: number;
}): Promise<{ items: NotificationItem[]; total: number }> {
  const userId = await requireUserId();
  const supabase = await createClient();
  const from = (options.page - 1) * NOTIFICATION_PAGE_SIZE;
  let query = supabase
    .from('notifications')
    .select('id, type, title, body, link, read_at, created_at, workspace:workspaces(name)', {
      count: 'exact',
    })
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, from + NOTIFICATION_PAGE_SIZE - 1);
  if (options.unreadOnly) query = query.is('read_at', null);
  const { data, count, error } = await query;
  if (error) throwQueryError('notifications', error);
  return {
    total: count ?? 0,
    items: data.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      link: safeNotificationLink(n.link),
      readAt: n.read_at,
      createdAt: n.created_at,
      workspaceName: n.workspace?.name ?? null,
    })),
  };
}

/** Types the user switched off (a missing row means on). */
export async function getDisabledNotificationTypes(): Promise<NotificationType[]> {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('type')
    .eq('user_id', userId)
    .eq('in_app', false);
  if (error) throwQueryError('notification preferences', error);
  return data.map((p) => p.type);
}
