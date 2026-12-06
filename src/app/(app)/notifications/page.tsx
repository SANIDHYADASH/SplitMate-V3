import Link from 'next/link';
import type { Metadata } from 'next';
import { format } from 'date-fns';
import { TZDate } from '@date-fns/tz';
import { BellRing, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Pagination } from '@/components/features/expenses/expense-list';
import {
  NotificationList,
  type NotificationDayGroup,
} from '@/components/features/notifications/notification-list';
import { NotificationsToolbar } from '@/components/features/notifications/notifications-toolbar';
import { formatDay, todayIn } from '@/lib/format/date';
import { NOTIFICATION_PAGE_SIZE, type NotificationItem } from '@/lib/notifications';
import { cn } from '@/lib/utils';
import { getMyPreferences } from '@/server/queries/expenses';
import { getUnreadNotificationCount, listNotifications } from '@/server/queries/notifications';

export const metadata: Metadata = { title: 'Notifications' };

function groupByDay(items: NotificationItem[], timeZone: string, dateFormat: string): NotificationDayGroup[] {
  const today = todayIn(timeZone);
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const yesterday = format(new Date(y, m - 1, d - 1), 'yyyy-MM-dd');
  const groups: NotificationDayGroup[] = [];
  for (const item of items) {
    const key = format(new TZDate(item.createdAt, timeZone), 'yyyy-MM-dd');
    let group = groups.at(-1);
    if (group?.key !== key) {
      const label = key === today ? 'Today' : key === yesterday ? 'Yesterday' : formatDay(key, dateFormat);
      group = { key, label, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

export default async function NotificationsPage({ searchParams }: PageProps<'/notifications'>) {
  const sp = await searchParams;
  const unreadOnly = sp.filter === 'unread';
  const requestedPage = Number.parseInt(typeof sp.page === 'string' ? sp.page : '1', 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  const [{ items, total }, unread, prefs] = await Promise.all([
    listNotifications({ unreadOnly, page }),
    getUnreadNotificationCount(),
    getMyPreferences(),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / NOTIFICATION_PAGE_SIZE));
  const hrefFor = (p: number) => {
    const params = new URLSearchParams();
    if (unreadOnly) params.set('filter', 'unread');
    if (p > 1) params.set('page', String(p));
    const query = params.toString();
    return query ? `/notifications?${query}` : '/notifications';
  };
  const tabs = [
    { href: '/notifications', label: 'All', active: !unreadOnly, count: null },
    { href: '/notifications?filter=unread', label: 'Unread', active: unreadOnly, count: unread },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Notifications"
        description="Activity from your workspaces, budgets and settlements."
        actions={<NotificationsToolbar hasUnread={unread > 0} hasRead={unreadOnly || total > unread} />}
      />

      <div className="flex items-center justify-between gap-3">
        <nav aria-label="Filter notifications" className="inline-flex rounded-xl border bg-muted/50 p-1">
          {tabs.map((tab) => (
            <Link
              key={tab.label}
              href={tab.href}
              aria-current={tab.active ? 'page' : undefined}
              className={cn(
                'flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors',
                tab.active
                  ? 'bg-background text-foreground shadow-elev-1'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
              {tab.count !== null && tab.count > 0 && (
                <span className="rounded-full bg-primary px-1.5 text-[11px] leading-4.5 font-semibold text-primary-foreground tabular-nums">
                  {tab.count > 99 ? '99+' : tab.count}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <Button variant="ghost" size="sm" asChild>
          <Link href="/settings/notifications">
            <Settings2 className="size-4" /> <span className="hidden sm:inline">Preferences</span>
          </Link>
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={BellRing}
          title={
            unreadOnly ? 'You’re all caught up' : page > 1 ? 'No more notifications' : 'No notifications yet'
          }
          description={
            unreadOnly
              ? 'New activity in your workspaces will appear here.'
              : 'When someone adds an expense with you, settles up or invites you, you’ll hear about it here.'
          }
          action={
            page > 1 ? (
              <Button variant="outline" asChild>
                <Link href={hrefFor(1)}>Back to the first page</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <NotificationList
          groups={groupByDay(items, prefs.timeZone, prefs.dateFormat)}
          timeZone={prefs.timeZone}
          dateFormat={prefs.dateFormat}
        />
      )}

      <Pagination page={Math.min(page, pageCount)} pageCount={pageCount} hrefFor={hrefFor} />
    </div>
  );
}
