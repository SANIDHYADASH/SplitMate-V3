'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { safeNotificationLink } from '@/lib/notifications';

type NotificationsContextValue = {
  userId: string;
  unread: number;
  /** Bumped whenever a notification arrives in realtime. */
  revision: number;
  /** Re-reads the unread count (call after any mutation). */
  refresh: () => Promise<void>;
};

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

export function useNotifications(): NotificationsContextValue {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error('useNotifications must be used inside NotificationsProvider');
  return value;
}

type InsertedRow = { id: string; title: string; body: string | null; link: string | null };

/** Unread count + realtime stream of the signed-in user's notifications (RLS limits rows to the owner). */
export function NotificationsProvider({
  userId,
  initialUnread,
  children,
}: {
  userId: string;
  initialUnread: number;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [unread, setUnread] = useState(initialUnread);
  const [revision, setRevision] = useState(0);
  // The layout re-renders with a fresh count after server mutations; adopt it.
  const [serverUnread, setServerUnread] = useState(initialUnread);
  if (serverUnread !== initialUnread) {
    setServerUnread(initialUnread);
    setUnread(initialUnread);
  }

  const refresh = useCallback(async () => {
    const { count, error } = await createClient()
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .is('read_at', null);
    if (!error) setUnread(count ?? 0);
  }, [userId]);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    void (async () => {
      // Realtime evaluates RLS with the user's JWT; hand it over before joining.
      await supabase.realtime.setAuth();
      if (cancelled) return;
      channel = supabase
        .channel(`notifications:${userId}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
          (payload) => {
            const row = payload.new as InsertedRow;
            setUnread((count) => count + 1);
            setRevision((r) => r + 1);
            const link = safeNotificationLink(row.link);
            toast(row.title, {
              id: `notification-${row.id}`,
              description: row.body ?? undefined,
              action: link ? { label: 'View', onClick: () => router.push(link) } : undefined,
            });
          },
        )
        .subscribe();
    })();

    // Catch up after the tab sleeps (sockets can drop events while suspended).
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [userId, router, refresh]);

  const value = useMemo(() => ({ userId, unread, revision, refresh }), [userId, unread, revision, refresh]);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}
