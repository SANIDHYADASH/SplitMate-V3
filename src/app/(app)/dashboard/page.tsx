import type { Metadata } from 'next';
import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import {
  ChevronRight,
  FolderKanban,
  FolderPlus,
  History,
  KeyRound,
  PieChart,
  ReceiptText,
  UserRound,
  Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ColumnChart, Sparkbars, type ChartPoint } from '@/components/shared/charts';
import { EmptyState } from '@/components/shared/empty-state';
import { Stagger } from '@/components/shared/motion';
import { ChangeChip, StatCard } from '@/components/shared/stat-card';
import { WorkspaceAvatar } from '@/components/shared/workspace-avatar';
import { MyInvitations } from '@/components/features/workspaces/my-invitations';
import { requireUser } from '@/lib/auth/session';
import { percentChange } from '@/lib/domain/insights';
import { formatMoney, sumMinor, type CurrencyFormat } from '@/lib/domain/money';
import { formatDay, todayIn } from '@/lib/format/date';
import { getMyPreferences } from '@/server/queries/expenses';
import { getSpendingByWorkspace, listRecentActivity } from '@/server/queries/insights';
import { listCurrencies, listMyInvitations, listMyWorkspaces } from '@/server/queries/workspaces';
import {
  bucketLabel,
  bucketStarts,
  daysBetween,
  presetRange,
  RANGE_LABELS,
  type Bucket,
  type DateRange,
} from '@/lib/reports/filters';

export const metadata: Metadata = { title: 'Dashboard' };

const DASHBOARD_PRESETS = [
  'this-month',
  'last-month',
  'last-30-days',
  'last-3-months',
  'this-year',
  'last-12-months',
] as const;
type DashboardPreset = (typeof DASHBOARD_PRESETS)[number];

function parsePreset(value: string | string[] | undefined): DashboardPreset {
  return DASHBOARD_PRESETS.find((p) => p === value) ?? 'this-month';
}

/** Few enough columns to read at a glance: days up to two weeks, weeks up to ~3 months, then months. */
function dashboardBucket(range: DateRange): Bucket {
  const days = daysBetween(range.from, range.to);
  if (days <= 14) return 'day';
  return days <= 92 ? 'week' : 'month';
}

type CurrencyTotal = { currency: CurrencyFormat; totalMinor: number; workspaces: number };

/** Totals per currency, most-used currency first. Amounts in different currencies are never added. */
function totalsByCurrency(entries: Array<{ currency: CurrencyFormat; minor: number }>): CurrencyTotal[] {
  const groups = new Map<string, { currency: CurrencyFormat; values: number[] }>();
  for (const e of entries) {
    const group = groups.get(e.currency.code) ?? { currency: e.currency, values: [] };
    group.values.push(e.minor);
    groups.set(e.currency.code, group);
  }
  return [...groups.values()]
    .map((g) => ({ currency: g.currency, totalMinor: sumMinor(g.values), workspaces: g.values.length }))
    .sort((a, b) => b.workspaces - a.workspaces || a.currency.code.localeCompare(b.currency.code));
}

function MultiCurrencyValue({ totals }: { totals: CurrencyTotal[] }) {
  const [first] = totals;
  return first ? formatMoney(first.totalMinor, first.currency) : '—';
}

function otherCurrencies(totals: CurrencyTotal[]): string | undefined {
  const others = totals.slice(1).filter((t) => t.totalMinor > 0);
  return others.length > 0
    ? `+ ${others.map((t) => formatMoney(t.totalMinor, t.currency)).join(' · ')}`
    : undefined;
}

export default async function DashboardPage({ searchParams }: PageProps<'/dashboard'>) {
  const [user, workspaces, invitations, currencies, prefs, params] = await Promise.all([
    requireUser(),
    listMyWorkspaces(),
    listMyInvitations(),
    listCurrencies(),
    getMyPreferences(),
    searchParams,
  ]);
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;
  const active = workspaces.filter((w) => !w.archivedAt);
  const activeIds = active.map((w) => w.id);
  const today = todayIn(prefs.timeZone);
  const preset = parsePreset(params.range);
  const range = presetRange(preset, today);
  const bucket = dashboardBucket(range);
  const days = daysBetween(range.from, range.to);
  const periodLabel = RANGE_LABELS[preset].toLowerCase();
  const [spending, recent] = await Promise.all([
    getSpendingByWorkspace(activeIds, range, bucket),
    listRecentActivity(activeIds, 6),
  ]);

  const localeOf = new Map(currencies.map((c) => [c.code, c.locale]));
  const currencyOf = (code: string): CurrencyFormat => ({ code, locale: localeOf.get(code) ?? 'en-IN' });
  const workspaceById = new Map(active.map((w) => [w.id, w]));
  const pendingInvites = invitations.filter((i) => i.kind === 'email_invite').length;

  const rows = active.map((w) => {
    const s = spending.get(w.id);
    return {
      workspace: w,
      currency: currencyOf(w.defaultCurrency),
      current: s?.current ?? { totalMinor: 0, count: 0, myShareMinor: 0, paidByMeMinor: 0 },
      previousMinor: s?.previousTotalMinor ?? 0,
      buckets: s?.buckets ?? [],
    };
  });
  const spent = totalsByCurrency(rows.map((r) => ({ currency: r.currency, minor: r.current.totalMinor })));
  const share = totalsByCurrency(rows.map((r) => ({ currency: r.currency, minor: r.current.myShareMinor })));
  const expenseCount = rows.reduce((n, r) => n + r.current.count, 0);
  const singleCurrency = spent.length === 1 && spent[0] ? spent[0] : null;
  const spentChange = singleCurrency
    ? percentChange(singleCurrency.totalMinor, sumMinor(rows.map((r) => r.previousMinor)))
    : null;
  const comparisonLabel = `vs previous ${days} days`;

  // The trend chart shows the most-used currency only; amounts in other currencies are never added.
  const chartCurrency = spent[0]?.currency;
  const chartRows = chartCurrency ? rows.filter((r) => r.currency.code === chartCurrency.code) : [];
  const trend: ChartPoint[] = bucketStarts(range, bucket).map((key, i) => ({
    key,
    label: bucketLabel(key, bucket),
    valueMinor: sumMinor(chartRows.map((r) => r.buckets[i]?.totalMinor ?? 0)),
  }));

  const actions = (
    <>
      <Button asChild variant="outline">
        <Link href="/join">
          <KeyRound className="size-4" /> Join with a code
        </Link>
      </Button>
      <Button asChild>
        <Link href="/workspaces/new">
          <FolderPlus className="size-4" /> Create workspace
        </Link>
      </Button>
    </>
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-2">
          <p className="eyebrow text-primary">{format(parseISO(today), 'EEEE, d MMMM')}</p>
          <h1 className="text-[2rem] leading-[1.1] font-bold tracking-tight sm:text-4xl lg:text-[2.75rem]">
            Welcome back, <span className="text-brand motion-safe:animate-gradient-pan">{firstName}</span>
            <span aria-hidden className="ml-2 inline-block origin-[70%_70%] motion-safe:animate-wave">
              👋
            </span>
          </h1>
          <p className="text-sm text-muted-foreground sm:text-base">
            Here’s how shared spending is tracking{' '}
            {preset === 'this-month' ? 'this month' : `over ${periodLabel}`}.
          </p>
        </div>
        {active.length > 0 && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
      </header>

      <MyInvitations invitations={invitations} />

      {active.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Create or join a workspace to get started"
          description="Workspaces group the people and expenses you share – a trip, your home, your team."
          action={actions}
        />
      ) : (
        <>
          <nav aria-label="Date range" className="flex flex-wrap items-center gap-2">
            {DASHBOARD_PRESETS.map((p) => (
              <Button
                key={p}
                asChild
                size="sm"
                variant={p === preset ? 'default' : 'outline'}
                className="rounded-full"
              >
                <Link
                  href={p === 'this-month' ? '/dashboard' : `/dashboard?range=${p}`}
                  aria-current={p === preset ? 'page' : undefined}
                  scroll={false}
                >
                  {RANGE_LABELS[p]}
                </Link>
              </Button>
            ))}
            <span className="text-xs text-muted-foreground">
              {formatDay(range.from, prefs.dateFormat)} – {formatDay(range.to, prefs.dateFormat)}
            </span>
          </nav>

          <Stagger
            as="section"
            aria-label="Summary"
            className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
          >
            <StatCard
              accent
              label="Spent"
              icon={Wallet}
              value={<MultiCurrencyValue totals={spent} />}
              change={singleCurrency ? { percent: spentChange, label: comparisonLabel } : undefined}
              hint={
                otherCurrencies(spent) ??
                `Across ${active.length} ${active.length === 1 ? 'workspace' : 'workspaces'}`
              }
            />
            <StatCard
              label="Your share"
              icon={UserRound}
              tone="violet"
              value={<MultiCurrencyValue totals={share} />}
              hint={otherCurrencies(share) ?? 'Your part of these costs'}
            />
            <StatCard
              label="Expenses"
              icon={ReceiptText}
              tone="teal"
              value={expenseCount.toLocaleString()}
              hint={`Recorded ${periodLabel}`}
            />
            <StatCard
              label="Workspaces"
              icon={FolderKanban}
              tone="amber"
              value={active.length.toLocaleString()}
              hint={
                pendingInvites > 0
                  ? `${pendingInvites} pending ${pendingInvites === 1 ? 'invitation' : 'invitations'}`
                  : 'All invitations handled'
              }
            />
          </Stagger>

          {chartCurrency ? (
            <Card className="accent-top min-w-0 overflow-hidden">
              <CardHeader>
                <CardTitle className="text-base">Spending trend</CardTitle>
                <CardDescription>
                  {RANGE_LABELS[preset]}, per {bucket}
                  {spent.length > 1 ? ` · ${chartCurrency.code} workspaces only` : ''}
                </CardDescription>
                <CardAction>
                  <Button asChild variant="ghost" size="sm">
                    <Link href={`/reports/overview?range=${preset}&currency=${chartCurrency.code}`}>
                      <PieChart className="size-4" /> Reports
                    </Link>
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                <ColumnChart
                  data={trend}
                  currency={chartCurrency}
                  caption={`Spending per ${bucket}, ${RANGE_LABELS[preset].toLowerCase()}`}
                />
              </CardContent>
            </Card>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <Card className="min-w-0 gap-0 pb-2">
              <CardHeader className="pb-4">
                <CardTitle className="text-base">Workspaces</CardTitle>
                <CardDescription>
                  {RANGE_LABELS[preset]}, with the trend per {bucket}
                </CardDescription>
                <CardAction>
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/workspaces">
                      View all <ChevronRight className="size-4" />
                    </Link>
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent className="px-2 sm:px-3">
                <ul className="space-y-0.5">
                  {rows.map((r) => {
                    const change = percentChange(r.current.totalMinor, r.previousMinor);
                    return (
                      <li key={r.workspace.id}>
                        <Link
                          href={`/w/${r.workspace.id}`}
                          className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-primary/[0.05] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:gap-4 sm:px-3 dark:hover:bg-primary/10"
                        >
                          <WorkspaceAvatar
                            name={r.workspace.name}
                            emoji={r.workspace.iconEmoji}
                            imageUrl={r.workspace.iconUrl}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{r.workspace.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {r.workspace.memberCount} {r.workspace.memberCount === 1 ? 'member' : 'members'}{' '}
                              · {r.current.count} {r.current.count === 1 ? 'expense' : 'expenses'}
                            </span>
                          </span>
                          <Sparkbars values={r.buckets.map((b) => b.totalMinor)} className="hidden sm:flex" />
                          <span className="flex w-28 shrink-0 flex-col items-end gap-1 sm:w-32">
                            <span className="money text-sm font-semibold">
                              {formatMoney(r.current.totalMinor, r.currency)}
                            </span>
                            {change !== null ? (
                              <span className="text-[11px]">
                                <ChangeChip percent={change} />
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">{periodLabel}</span>
                            )}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="text-base">Recent activity</CardTitle>
                <CardDescription>Latest expenses across your workspaces</CardDescription>
              </CardHeader>
              <CardContent>
                {recent.length === 0 ? (
                  <EmptyState
                    variant="inline"
                    icon={History}
                    title="Nothing recorded yet"
                    description="New expenses in any of your workspaces show up here."
                    className="py-6"
                  />
                ) : (
                  <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[9px] before:w-px before:bg-linear-to-b before:from-primary/50 before:via-chart-5/30 before:to-border">
                    {recent.map((e) => {
                      const w = workspaceById.get(e.workspaceId);
                      return (
                        <li key={e.id} className="relative">
                          <Link
                            href={`/w/${e.workspaceId}/expenses/${e.id}`}
                            className="group flex items-start gap-3 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          >
                            {w ? (
                              <WorkspaceAvatar
                                name={w.name}
                                emoji={w.iconEmoji}
                                imageUrl={w.iconUrl}
                                size="xs"
                                className="relative ring-4 ring-card"
                              />
                            ) : (
                              <span className="size-5 shrink-0 rounded-[5px] bg-muted ring-4 ring-card" />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium group-hover:text-primary">
                                {e.title}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {w?.name ?? 'Workspace'} · {formatDay(e.expenseDate, prefs.dateFormat)}
                              </span>
                            </span>
                            <span className="money shrink-0 text-sm font-medium">
                              {w ? formatMoney(e.amountMinor, currencyOf(w.defaultCurrency)) : null}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
