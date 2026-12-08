import type { Metadata } from 'next';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  Check,
  ChevronRight,
  HandCoins,
  Minus,
  PieChart,
  ReceiptText,
  UserRound,
  Wallet,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ColumnChart, StackedBar, type Segment } from '@/components/shared/charts';
import { EmptyState } from '@/components/shared/empty-state';
import { Stagger } from '@/components/shared/motion';
import { ProgressMeter } from '@/components/shared/progress-meter';
import { StatCard } from '@/components/shared/stat-card';
import { CategoryIcon } from '@/components/features/expenses/expense-list';
import { JoinCodeCard } from '@/components/features/workspaces/join-code-card';
import { percentChange, shareOf } from '@/lib/domain/insights';
import { formatMoney, sumMinor } from '@/lib/domain/money';
import { formatDay } from '@/lib/format/date';
import { initials } from '@/lib/format/text';
import { ROLE_LABELS, type Permission } from '@/lib/permissions';
import { parseExpenseFilters } from '@/lib/validation/expenses';
import { getMyPreferences, listExpenses } from '@/server/queries/expenses';
import { getWorkspaceSpending } from '@/server/queries/insights';
import { getWorkspaceBalances } from '@/server/queries/settlements';
import { cn } from '@/lib/utils';
import {
  getWorkspaceContext,
  listCategories,
  listCurrencies,
  listMembers,
  listParticipants,
} from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Overview' };

const PERMISSION_LABELS: Array<[Permission, string]> = [
  ['add_guests', 'Add guest participants'],
  ['record_settlements', 'Record settlements'],
  ['delete_own_expense', 'Delete your own expenses'],
  ['edit_any_expense', 'Edit anyone’s expenses'],
  ['manage_budgets', 'Manage budgets'],
  ['manage_categories', 'Manage categories & payment methods'],
  ['view_reports', 'View reports'],
  ['manage_members', 'Manage members and join requests'],
];

/** Categories listed individually in the breakdown; the rest are grouped as "Other". */
const TOP_CATEGORIES = 5;
const OTHER_COLOR = 'var(--muted-foreground)';

function monthLabel(key: string): string {
  const [y = 1970, m = 1] = key.split('-').map(Number);
  return format(new Date(y, m - 1, 1), 'MMM');
}

export default async function WorkspaceOverviewPage({ params }: PageProps<'/w/[workspaceId]'>) {
  const { workspaceId } = await params;
  const [ctx, members, participants, recent, categories, currencies, prefs, spending, balances] =
    await Promise.all([
      getWorkspaceContext(workspaceId),
      listMembers(workspaceId),
      listParticipants(workspaceId),
      listExpenses(workspaceId, parseExpenseFilters({ type: 'expense' }), 5),
      listCategories(workspaceId),
      listCurrencies(),
      getMyPreferences(),
      getWorkspaceSpending(workspaceId),
      getWorkspaceBalances(workspaceId),
    ]);
  const guests = participants.filter((p) => p.isGuest && !p.archivedAt);
  const { workspace, can } = ctx;
  const expensesHref = `/w/${workspace.id}/expenses`;
  const currency = {
    code: workspace.default_currency,
    locale: currencies.find((c) => c.code === workspace.default_currency)?.locale ?? 'en-IN',
  };
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const names = new Map(participants.map((p) => [p.id, p.displayName]));
  const myNet = balances.find((b) => b.participantId === ctx.myParticipantId)?.netMinor ?? 0;
  const unsettled = balances.filter((b) => b.netMinor !== 0).length;

  const { current, months, byCategory } = spending;
  const previousMonth = months[months.length - 2];
  const change = percentChange(current.totalMinor, spending.previousTotalMinor);
  const trend = months.map((m) => ({ key: m.key, label: monthLabel(m.key), valueMinor: m.totalMinor }));
  const trendTotal = sumMinor(months.map((m) => m.totalMinor));

  const segments: Segment[] = byCategory.slice(0, TOP_CATEGORIES).map((c) => {
    const category = categoryById.get(c.categoryId);
    return {
      key: c.categoryId,
      label: category?.name ?? 'Uncategorised',
      valueMinor: c.totalMinor,
      color: category?.color ?? OTHER_COLOR,
    };
  });
  const rest = byCategory.slice(TOP_CATEGORIES);
  if (rest.length > 0) {
    segments.push({
      key: 'other',
      label: `Other (${rest.length})`,
      valueMinor: sumMinor(rest.map((c) => c.totalMinor)),
      color: OTHER_COLOR,
    });
  }

  return (
    <div className="space-y-6">
      {workspace.description && (
        <p className="max-w-3xl text-sm break-words whitespace-pre-line text-muted-foreground">
          {workspace.description}
        </p>
      )}

      <Stagger
        as="section"
        aria-label="This month"
        className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
      >
        <StatCard
          accent
          label="Spent this month"
          icon={Wallet}
          value={formatMoney(current.totalMinor, currency)}
          change={{ percent: change, label: 'vs last month' }}
          hint={change === null ? 'Nothing last month to compare' : undefined}
        />
        <StatCard
          label="Your share"
          icon={UserRound}
          tone="violet"
          value={formatMoney(current.myShareMinor, currency)}
          hint={
            current.totalMinor > 0
              ? `${shareOf(current.myShareMinor, current.totalMinor)}% of this month`
              : 'Nothing owed yet'
          }
        />
        <StatCard
          label="You paid"
          icon={HandCoins}
          tone="teal"
          value={formatMoney(current.paidByMeMinor, currency)}
          hint={
            current.totalMinor > 0
              ? `${shareOf(current.paidByMeMinor, current.totalMinor)}% of this month`
              : 'No payments yet'
          }
        />
        <StatCard
          label="Expenses"
          icon={ReceiptText}
          tone="amber"
          value={current.count.toLocaleString(currency.locale)}
          hint={`${previousMonth?.count ?? 0} last month`}
        />
      </Stagger>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card className="accent-top overflow-hidden">
            <CardHeader>
              <CardDescription>Last {months.length} months</CardDescription>
              <CardTitle className="money text-2xl">{formatMoney(trendTotal, currency)}</CardTitle>
            </CardHeader>
            <CardContent>
              <ColumnChart
                data={trend}
                currency={currency}
                caption={`Spending per month in ${workspace.name}`}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent expenses</CardTitle>
              <CardDescription>
                {recent.totalCount === 0
                  ? 'Nothing recorded yet.'
                  : `${recent.totalCount} ${recent.totalCount === 1 ? 'expense' : 'expenses'} · ${formatMoney(recent.totalAmountMinor, currency)} in total`}
              </CardDescription>
              {recent.totalCount > 0 && (
                <CardAction>
                  <Button asChild variant="ghost" size="sm">
                    <Link href={expensesHref}>
                      View all <ChevronRight className="size-4" />
                    </Link>
                  </Button>
                </CardAction>
              )}
            </CardHeader>
            <CardContent>
              {recent.items.length === 0 ? (
                <EmptyState
                  variant="inline"
                  icon={ReceiptText}
                  title="No expenses yet"
                  description="Shared costs you add appear here, newest first."
                />
              ) : (
                <ul className="-mx-2 space-y-0.5">
                  {recent.items.map((e) => {
                    const c = e.categoryId ? categoryById.get(e.categoryId) : undefined;
                    return (
                      <li key={e.id}>
                        <Link
                          href={`${expensesHref}/${e.id}`}
                          className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/60"
                        >
                          <CategoryIcon
                            category={c && { name: c.name, icon: c.icon, color: c.color }}
                            className="size-9 rounded-lg"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{e.title}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {formatDay(e.expenseDate, prefs.dateFormat)} ·{' '}
                              {e.paidByParticipantId === ctx.myParticipantId
                                ? 'You'
                                : (names.get(e.paidByParticipantId) ?? 'Unknown')}{' '}
                              paid
                            </span>
                          </span>
                          <span className="money text-sm font-semibold">
                            {formatMoney(e.amountMinor, currency)}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">People</CardTitle>
              <CardDescription>
                {members.length} {members.length === 1 ? 'member' : 'members'} · {guests.length}{' '}
                {guests.length === 1 ? 'guest' : 'guests'}
              </CardDescription>
              <CardAction>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/w/${workspace.id}/members`}>
                    Manage <ChevronRight className="size-4" />
                  </Link>
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                {members.slice(0, 8).map((m) => (
                  <li key={m.userId} className="flex min-w-0 items-center gap-3">
                    <Avatar className="size-8 ring-1 ring-border">
                      {m.avatarUrl && <AvatarImage src={m.avatarUrl} alt="" />}
                      <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
                        {initials(m.fullName)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {m.fullName}
                      {m.userId === ctx.userId && <span className="text-muted-foreground"> (you)</span>}
                    </span>
                    {m.role !== 'member' && <Badge variant="soft">{ROLE_LABELS[m.role]}</Badge>}
                  </li>
                ))}
              </ul>
              {members.length > 8 && (
                <p className="mt-3 text-xs text-muted-foreground">and {members.length - 8} more</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardDescription>Your balance</CardDescription>
              <CardTitle
                className={cn('money text-2xl', myNet > 0 && 'text-success', myNet < 0 && 'text-destructive')}
              >
                {myNet === 0
                  ? 'All settled'
                  : myNet > 0
                    ? `Owed ${formatMoney(myNet, currency)}`
                    : `You owe ${formatMoney(-myNet, currency)}`}
              </CardTitle>
              <CardAction>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/w/${workspace.id}/settlements`}>
                    Settle up <ChevronRight className="size-4" />
                  </Link>
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {unsettled === 0
                ? 'Everyone in this workspace is settled up.'
                : `${unsettled} ${unsettled === 1 ? 'person has' : 'people have'} an open balance.`}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Where it went</CardTitle>
              <CardDescription>This month by category</CardDescription>
            </CardHeader>
            <CardContent>
              {segments.length === 0 ? (
                <EmptyState
                  variant="inline"
                  icon={PieChart}
                  title="No spending this month"
                  description="Categories show up here once this month has expenses."
                  className="py-6"
                />
              ) : (
                <div className="space-y-5">
                  <StackedBar
                    segments={segments}
                    total={current.totalMinor}
                    label={`Spending by category: ${segments
                      .map((s) => `${s.label} ${shareOf(s.valueMinor, current.totalMinor)}%`)
                      .join(', ')}`}
                  />
                  <ul className="space-y-4">
                    {segments.map((s) => (
                      <li key={s.key} className="space-y-1.5">
                        <div className="flex items-center gap-2 text-sm">
                          <span
                            aria-hidden
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: s.color }}
                          />
                          <span className="min-w-0 flex-1 truncate">{s.label}</span>
                          <span className="money font-medium">{formatMoney(s.valueMinor, currency)}</span>
                          <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">
                            {shareOf(s.valueMinor, current.totalMinor)}%
                          </span>
                        </div>
                        <ProgressMeter
                          value={s.valueMinor}
                          max={current.totalMinor}
                          label={s.label}
                          color={s.color}
                          size="sm"
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>

          <JoinCodeCard
            workspaceId={workspace.id}
            workspaceName={workspace.name}
            code={workspace.join_code}
            enabled={workspace.join_enabled}
            requiresApproval={workspace.join_requires_approval}
            canManage={false}
            archived={ctx.archived}
          />

          <Card>
            <CardHeader>
              <CardTitle className="text-base">What you can do</CardTitle>
              <CardDescription>As {ROLE_LABELS[ctx.role].toLowerCase()} of this workspace.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2.5 text-sm">
                {PERMISSION_LABELS.map(([perm, label]) => (
                  <li key={perm} className="flex items-center gap-2.5">
                    {can[perm] ? (
                      <span className="flex size-5 items-center justify-center rounded-full bg-success/12 text-success">
                        <Check className="size-3" aria-label="Allowed" />
                      </span>
                    ) : (
                      <span className="flex size-5 items-center justify-center rounded-full bg-muted text-muted-foreground">
                        <Minus className="size-3" aria-label="Not allowed" />
                      </span>
                    )}
                    <span className={can[perm] ? '' : 'text-muted-foreground'}>{label}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
