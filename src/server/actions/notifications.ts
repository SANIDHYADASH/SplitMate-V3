'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, type ActionResult } from '@/lib/action-result';
import { requireUserId } from '@/lib/auth/session';
import { isNotificationType } from '@/lib/notifications';
import { dbFailure } from '@/server/db-error';
import { INVALID_REQUEST, parseIds } from '@/server/action-utils';

// Only the notification pages render notification state on the server; the bell refreshes itself.
function revalidateNotifications(): void {
  revalidatePath('/notifications');
}

export async function setNotificationReadAction(id: unknown, read: unknown): Promise<ActionResult> {
  const ids = parseIds({ id });
  if (!ids || typeof read !== 'boolean') return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: read ? new Date().toISOString() : null })
    .eq('id', ids.id);
  if (error) return dbFailure(error, 'mark notification');
  revalidateNotifications();
  return ok(undefined);
}

export async function markAllNotificationsReadAction(): Promise<ActionResult> {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('read_at', null);
  if (error) return dbFailure(error, 'mark all notifications');
  revalidateNotifications();
  return ok(undefined, 'All caught up.');
}

export async function deleteNotificationAction(id: unknown): Promise<ActionResult> {
  const ids = parseIds({ id });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.from('notifications').delete().eq('id', ids.id);
  if (error) return dbFailure(error, 'delete notification');
  revalidateNotifications();
  return ok(undefined, 'Notification deleted.');
}

export async function clearReadNotificationsAction(): Promise<ActionResult> {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('user_id', userId)
    .not('read_at', 'is', null);
  if (error) return dbFailure(error, 'clear notifications');
  revalidateNotifications();
  return ok(undefined, 'Read notifications cleared.');
}

/** On = no row (the default); off = a row with in_app=false. Avoids upsert, which needs UPDATE on the key. */
export async function setNotificationPreferenceAction(
  type: unknown,
  enabled: unknown,
): Promise<ActionResult> {
  if (!isNotificationType(type) || typeof enabled !== 'boolean') return fail(INVALID_REQUEST);
  const userId = await requireUserId();
  const supabase = await createClient();
  if (enabled) {
    const { error } = await supabase
      .from('notification_preferences')
      .delete()
      .eq('user_id', userId)
      .eq('type', type);
    if (error) return dbFailure(error, 'enable notification type');
  } else {
    const { data, error } = await supabase
      .from('notification_preferences')
      .update({ in_app: false })
      .eq('user_id', userId)
      .eq('type', type)
      .select('type');
    if (error) return dbFailure(error, 'disable notification type');
    if (data.length === 0) {
      const { error: insertError } = await supabase
        .from('notification_preferences')
        .insert({ user_id: userId, type, in_app: false });
      // 23505: a parallel request inserted it first – the outcome is the same.
      if (insertError && insertError.code !== '23505') {
        return dbFailure(insertError, 'disable notification type');
      }
    }
  }
  revalidatePath('/settings/notifications');
  return ok(undefined);
}
