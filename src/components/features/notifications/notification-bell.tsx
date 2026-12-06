'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, BellOff, CheckCheck, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useServerAction } from '@/hooks/use-server-action';
import { relativeTime } from '@/lib/format/date';
import { safeNotificationLink, type NotificationItem } from '@/lib/notifications';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { markAllNotificationsReadAction, setNotificationReadAction } from '@/server/actions/notifications';
import { NotificationIcon } from './notification-icon';
import { useNotifications } from './notifications-provider';

const BELL_LIMIT = 8;

export function unreadLabel(count: number): string {
  return count > 99 ? '99+' : String(count);
}

/** Latest notifications for the bell; null when the request fails. */
async function fetchLatest(userId: string): Promise<NotificationItem[] | null> {
  const { data, error } = await createClient()
    .from('notifications')
    .select('id, type, title, body, link, read_at, created_at, workspace:workspaces(name)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(BELL_LIMIT);
  if (error) return null;
  return data.map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    link: safeNotificationLink(n.link),
    readAt: n.read_at,
    createdAt: n.created_at,
    workspaceName: n.workspace?.name ?? null,
  }));
}

export function NotificationBell() {
  const { userId, unread, revision, refresh } = useNotifications();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { pending, run } = useServerAction();

  const apply = useCallback((latest: NotificationItem[] | null) => {
    setFailed(latest === null);
    if (latest) setItems(latest);
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchLatest(userId).then((latest) => {
      if (!cancelled) apply(latest);
    });
    return () => {
      cancelled = true;
    };
  }, [open, revision, userId, apply]);

  const markRead = (item: NotificationItem) => {
    setOpen(false);
    if (item.readAt) return;
    void setNotificationReadAction(item.id, true).then(() => refresh());
  };

  const markAll = async () => {
    const result = await run(() => markAllNotificationsReadAction(), { successToast: false });
    if (!result.ok) return;
    const [, latest] = await Promise.all([refresh(), fetchLatest(userId)]);
    apply(latest);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <Bell className="size-4.5" />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-linear-to-br from-primary to-chart-5 px-1 text-[10px] leading-none font-semibold text-white tabular-nums ring-2 ring-background motion-safe:animate-in motion-safe:zoom-in-50">
              {unreadLabel(unread)}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        className="w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden p-0"
      >
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <p className="font-semibold">Notifications</p>
            <p className="text-xs text-muted-foreground">
              {unread > 0 ? `${unread} unread` : 'You’re all caught up'}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {unread > 0 && (
              <Button variant="ghost" size="sm" disabled={pending} onClick={markAll}>
                <CheckCheck className="size-4" /> Mark all read
              </Button>
            )}
            <Button variant="ghost" size="icon" className="size-8" asChild>
              <Link
                href="/settings/notifications"
                aria-label="Notification settings"
                onClick={() => setOpen(false)}
              >
                <Settings2 className="size-4" />
              </Link>
            </Button>
          </div>
        </div>
        <div className="scrollbar-thin max-h-[min(26rem,60dvh)] overflow-y-auto">
          {items === null ? (
            failed ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                Notifications could not be loaded.
              </p>
            ) : (
              <ul aria-busy className="space-y-1 p-2">
                {Array.from({ length: 3 }, (_, i) => (
                  <li key={i} className="flex gap-3 rounded-lg p-2">
                    <span className="size-9 animate-pulse rounded-xl bg-muted" />
                    <span className="flex-1 space-y-2 pt-1">
                      <span className="block h-3 w-3/4 animate-pulse rounded bg-muted" />
                      <span className="block h-3 w-1/2 animate-pulse rounded bg-muted" />
                    </span>
                  </li>
                ))}
              </ul>
            )
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
              <BellOff className="size-6" />
              Nothing here yet. Activity in your workspaces will show up here.
            </div>
          ) : (
            <ul className="p-1.5">
              {items.map((item) => (
                <li key={item.id}>
                  <BellItem item={item} onSelect={() => markRead(item)} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-t p-1.5">
          <Button variant="ghost" className="w-full" asChild>
            <Link href="/notifications" onClick={() => setOpen(false)}>
              View all notifications
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function BellItem({ item, onSelect }: { item: NotificationItem; onSelect: () => void }) {
  const content = (
    <>
      <NotificationIcon type={item.type} />
      <span className="min-w-0 flex-1">
        <span className={cn('line-clamp-2 text-sm', item.readAt ? 'text-muted-foreground' : 'font-medium')}>
          {item.title}
        </span>
        {item.body && <span className="line-clamp-1 text-xs text-muted-foreground">{item.body}</span>}
        <span className="mt-0.5 block text-[11px] text-muted-foreground">
          {item.workspaceName ? `${item.workspaceName} · ` : ''}
          {relativeTime(item.createdAt)}
        </span>
      </span>
      {!item.readAt && (
        <span aria-label="Unread" className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />
      )}
    </>
  );
  const className =
    'flex w-full gap-3 rounded-lg p-2.5 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent';
  return item.link ? (
    <Link href={item.link} className={className} onClick={onSelect}>
      {content}
    </Link>
  ) : (
    <button type="button" className={className} onClick={onSelect}>
      {content}
    </button>
  );
}
