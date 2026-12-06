'use client';

import Link from 'next/link';
import { Check, EllipsisVertical, MailOpen, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useServerAction } from '@/hooks/use-server-action';
import { formatDateTime, relativeTime } from '@/lib/format/date';
import { NOTIFICATION_TYPES, type NotificationItem } from '@/lib/notifications';
import { cn } from '@/lib/utils';
import { deleteNotificationAction, setNotificationReadAction } from '@/server/actions/notifications';
import { NotificationIcon } from './notification-icon';
import { useNotifications } from './notifications-provider';

export type NotificationDayGroup = { key: string; label: string; items: NotificationItem[] };

export function NotificationList({
  groups,
  timeZone,
  dateFormat,
}: {
  groups: NotificationDayGroup[];
  timeZone: string;
  dateFormat: string;
}) {
  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.key} aria-labelledby={`day-${group.key}`} className="space-y-2">
          <h2 id={`day-${group.key}`} className="eyebrow px-1 text-muted-foreground">
            {group.label}
          </h2>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-elev-1">
            {group.items.map((item) => (
              <NotificationRow key={item.id} item={item} timeZone={timeZone} dateFormat={dateFormat} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function NotificationRow({
  item,
  timeZone,
  dateFormat,
}: {
  item: NotificationItem;
  timeZone: string;
  dateFormat: string;
}) {
  const { refresh } = useNotifications();
  const { pending, run } = useServerAction();
  const unread = !item.readAt;

  const setRead = async (read: boolean) => {
    const result = await run(() => setNotificationReadAction(item.id, read));
    if (result.ok) await refresh();
  };

  const open = () => {
    if (unread) void setNotificationReadAction(item.id, true).then(() => refresh());
  };

  const remove = async () => {
    const result = await run(() => deleteNotificationAction(item.id));
    if (result.ok) await refresh();
  };

  const body = (
    <>
      <NotificationIcon type={item.type} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className={cn('text-sm', unread ? 'font-semibold' : 'text-foreground/85')}>{item.title}</p>
        {item.body && <p className="text-sm text-muted-foreground">{item.body}</p>}
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <span>{NOTIFICATION_TYPES[item.type]?.label}</span>
          {item.workspaceName && (
            <>
              <span aria-hidden>·</span>
              <span className="max-w-48 truncate">{item.workspaceName}</span>
            </>
          )}
          <span aria-hidden>·</span>
          <time
            dateTime={item.createdAt}
            title={formatDateTime(item.createdAt, dateFormat, timeZone)}
            suppressHydrationWarning
          >
            {relativeTime(item.createdAt)}
          </time>
        </p>
      </div>
    </>
  );

  return (
    <li
      className={cn(
        'group relative flex items-start gap-1 transition-colors hover:bg-accent/50',
        unread && 'bg-primary/[0.035]',
      )}
    >
      {unread && <span aria-hidden className="absolute inset-y-3 left-0 w-0.5 rounded-r-full bg-primary" />}
      {item.link ? (
        <Link
          href={item.link}
          onClick={open}
          className="flex min-w-0 flex-1 gap-3 px-4 py-3.5 outline-none focus-visible:bg-accent"
        >
          {body}
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 gap-3 px-4 py-3.5">{body}</div>
      )}
      <div className="flex shrink-0 items-center gap-1 py-3 pr-2">
        {unread && <span className="sr-only">Unread</span>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-8" disabled={pending} aria-label="Actions">
              <EllipsisVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {unread ? (
              <DropdownMenuItem onSelect={() => void setRead(true)}>
                <Check className="size-4" /> Mark as read
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => void setRead(false)}>
                <MailOpen className="size-4" /> Mark as unread
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
              <Trash2 className="size-4" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
