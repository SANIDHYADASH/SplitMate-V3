import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import { ArrowLeft, BellRing, CalendarRange, Gauge, PiggyBank, TrendingUp, Wallet } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AppIcon } from '@/components/shared/app-icon';
import { ColumnChart, StackedBar } from '@/components/shared/charts';
import { EmptyState } from '@/components/shared/empty-state';
import { Stagger } from '@/components/shared/motion';
import { PageHeader } from '@/components/shared/page-header';
import { ProgressMeter } from '@/components/shared/progress-meter';
import { StatCard } from '@/components/shared/stat-card';
import {
  EXCEEDED_LEVEL,
  budgetPace,
  crossedLevels,
  percentUsed,
  type BudgetPeriod,
} from '@/lib/domain/budgets';
import { formatMoney } from '@/lib/domain/money';
import { formatDateTime, formatDay } from '@/lib/format/date';
import { cn } from '@/lib/utils';
import type {
  BudgetAlert,
  BudgetHistoryEntry,
  BudgetSpendingItem,
  BudgetSummary,
} from '@/server/queries/budgets';
import { BudgetActions } from './budget-actions';
import { budgetMeterColor, BudgetStatusBadge, scheduleLabel, windowLabel } from './budget-card';
import type { BudgetEnv } from './budget-data';

function shortWindowLabel(period: BudgetPeriod, start: string, dateFormat: string): string {
  const d = parseISO(start);
  if (period === 'monthly') return format(d, 'MMM yy');
  if (period === 'yearly') return format(d, 'yyyy');
  if (period === 'weekly') return format(d, 'd MMM');
  return formatDay(start, dateFormat);
}

function levelLabel(level: number): string {
  if (level === EXCEEDED_LEVEL) return 'Over budget';
  if (level === 100) return 'Fully used';
  return `${level}% used`;
}

export function BudgetDetail({
  budget: b,
  env,
  history,
  breakdown,
  alerts,
  canEdit,
  listHref,
  headingLevel,
}: {
  budget: BudgetSummary;
  env: BudgetEnv;
  history: BudgetHistoryEntry[];
  breakdown: BudgetSpendingItem[];
  alerts: BudgetAlert[];
  canEdit: boolean;
  listHref: string;
  headingLevel: 'h1' | 'h2';
}) {
  const currency = env.currencyFor(b.workspaceId);
  const { today, dateFormat } = env;
  const archived = b.archivedAt !== null;
  const left = b.amountMinor - b.spentMinor;
  const pct = percentUsed(b.spentMinor, b.amountMinor);
  const pace = budgetPace({ start: b.periodStart, end: b.periodEnd }, today, b.spentMinor, b.amountMinor);
  const running = today >= b.periodStart && today <= b.periodEnd;
  const ws = b.workspaceId ? env.workspaces.get(b.workspaceId) : undefined;
  const where =
    b.scope === 'workspace'
      ? 'Workspace budget · full expense amounts'
      : ws
        ? `Personal · your share in ${ws.name}`
        : 'Personal · your share across all workspaces';
  const categoryNames = new Map(
    (b.workspaceId ? (env.categories.get(b.workspaceId) ?? []) : []).map((c) => [c.id, c.name]),
  );
  const crossed = new Set(crossedLevels(b.spentMinor, b.amountMinor, b.alertThresholds));
  const chronological = [...history].reverse();

  return (
    <div className="space-y-6">
      <Link
        href={listHref}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> All budgets
      </Link>

      <PageHeader
        as={headingLevel}
        title={b.name}
        eyebrow={
          <span className="inline-flex items-center gap-2">
            {archived ? (
              <Badge variant="outline">Archived</Badge>
            ) : (
              <BudgetStatusBadge spentMinor={b.spentMinor} amountMinor={b.amountMinor} />
            )}
            <span>{scheduleLabel(b)}</span>
          </span>
        }
        description={where}
        actions={
          canEdit && (
            <BudgetActions
              budget={{
                id: b.id,
                scope: b.scope,
                workspaceId: b.workspaceId,
                updatedAt: b.updatedAt,
                name: b.name,
                description: b.description,
                amountMinor: b.amountMinor,
                period: b.period,
                startDate: b.startDate,
                endDate: b.endDate,
                isRecurring: b.isRecurring,
                alertThresholds: b.alertThresholds,
                notify: b.notify,
                categoryIds: b.categoryIds,
              }}
              archived={archived}
              workspaces={env.workspaceOptions}
              personalCurrencySymbol={env.personalCurrency.symbol}
              today={today}
              listHref={listHref}
            />
          )
        }
      />

      {b.description && <p className="max-w-prose text-sm whitespace-pre-line">{b.description}</p>}

      <Stagger className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          accent
          label="Spent this period"
          icon={Wallet}
          value={formatMoney(b.spentMinor, currency)}
          hint={`${pct}% of ${formatMoney(b.amountMinor, currency)} · ${b.txCount} ${b.txCount === 1 ? 'expense' : 'expenses'}`}
        />
        <StatCard
          label={left < 0 ? 'Over budget by' : 'Left to spend'}
          icon={PiggyBank}
          tone={left < 0 ? 'danger' : 'success'}
          value={
            <span className={cn(left < 0 && 'text-destructive')}>
              {formatMoney(Math.abs(left), currency)}
            </span>
          }
          hint={windowLabel(b.periodStart, b.periodEnd, dateFormat)}
        />
        <StatCard
          label="Daily allowance"
          icon={Gauge}
          tone="teal"
          value={pace.dailyAllowanceMinor === null ? '—' : formatMoney(pace.dailyAllowanceMinor, currency)}
          hint={
            pace.dailyAllowanceMinor === null
              ? 'This period has ended.'
              : `For the ${running ? pace.remainingDays + 1 : pace.totalDays} days left, including today.`
          }
        />
        <StatCard
          label="Projected by period end"
          icon={TrendingUp}
          tone={pace.projectedMinor !== null && pace.projectedMinor > b.amountMinor ? 'warning' : 'violet'}
          value={pace.projectedMinor === null ? '—' : formatMoney(pace.projectedMinor, currency)}
          hint={
            pace.projectedMinor === null
              ? 'Starts on ' + formatDay(b.periodStart, dateFormat)
              : running
                ? 'At the current pace.'
                : 'Final spending for this period.'
          }
        />
      </Stagger>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">This period</CardTitle>
          <CardDescription>
            Day {pace.elapsedDays} of {pace.totalDays}
            {running && ` · an even pace would be ${formatMoney(pace.expectedByNowMinor, currency)} by today`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ProgressMeter
            label={`${pct}% of the budget used`}
            value={b.spentMinor}
            max={b.amountMinor}
            color={budgetMeterColor(b.spentMinor, b.amountMinor)}
            valueLabel={`${formatMoney(b.spentMinor, currency)} of ${formatMoney(b.amountMinor, currency)}`}
          />
          <ProgressMeter
            label="Time elapsed"
            value={pace.elapsedDays}
            max={pace.totalDays}
            tone="muted"
            size="sm"
            valueLabel={`${Math.round((pace.elapsedDays * 100) / pace.totalDays)}% of the period`}
          />
          {b.categoryIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              <span className="text-xs text-muted-foreground">Counts only:</span>
              {b.categoryIds.map((id) => (
                <Badge key={id} variant="outline">
                  {categoryNames.get(id) ?? 'Removed category'}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Budget vs actual</CardTitle>
            <CardDescription>
              {b.isRecurring
                ? `The last ${history.length} periods.`
                : 'This budget runs for a single period.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {chronological.length > 1 && (
              <ColumnChart
                caption={`Spending per period for ${b.name}`}
                currency={currency}
                data={chronological.map((h) => ({
                  key: h.periodStart,
                  label: shortWindowLabel(b.period, h.periodStart, dateFormat),
                  valueMinor: h.spentMinor,
                }))}
              />
            )}
            <ul className="space-y-3">
              {history.map((h) => (
                <li key={h.periodStart}>
                  <ProgressMeter
                    size="sm"
                    label={windowLabel(h.periodStart, h.periodEnd, dateFormat)}
                    value={h.spentMinor}
                    max={h.amountMinor}
                    color={budgetMeterColor(h.spentMinor, h.amountMinor)}
                    valueLabel={`${formatMoney(h.spentMinor, currency)} of ${formatMoney(h.amountMinor, currency)} (${percentUsed(h.spentMinor, h.amountMinor)}%)`}
                  />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Where it went</CardTitle>
            <CardDescription>Spending by category this period.</CardDescription>
          </CardHeader>
          <CardContent>
            {breakdown.length === 0 ? (
              <EmptyState
                variant="inline"
                icon={CalendarRange}
                title="Nothing spent yet"
                description="Expenses that count toward this budget will appear here."
              />
            ) : (
              <div className="space-y-4">
                <StackedBar
                  label="Spending by category"
                  total={b.spentMinor}
                  segments={breakdown.map((c) => ({
                    key: `${c.workspaceId}-${c.categoryId}`,
                    label: c.name,
                    valueMinor: c.amountMinor,
                    color: c.color,
                  }))}
                />
                <ul className="divide-y">
                  {breakdown.map((c) => {
                    const href = `/w/${c.workspaceId}/expenses?${new URLSearchParams({
                      category: c.categoryId,
                      from: b.periodStart,
                      to: b.periodEnd,
                    })}`;
                    return (
                      <li key={`${c.workspaceId}-${c.categoryId}`}>
                        <Link
                          href={href}
                          className="flex items-center gap-3 rounded-md py-2.5 hover:bg-muted/50"
                        >
                          <span
                            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-white"
                            style={{ backgroundColor: c.color }}
                          >
                            <AppIcon name={c.icon} className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{c.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {!b.workspaceId &&
                                `${env.workspaces.get(c.workspaceId)?.name ?? 'Workspace'} · `}
                              {c.count} {c.count === 1 ? 'expense' : 'expenses'}
                            </span>
                          </span>
                          <span className="text-right">
                            <span className="money block text-sm font-semibold">
                              {formatMoney(c.amountMinor, currency)}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {percentUsed(c.amountMinor, b.spentMinor)}%
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Alerts</CardTitle>
          <CardDescription>
            {b.notify
              ? b.scope === 'workspace'
                ? 'Every member is notified once per period when spending reaches each level.'
                : 'You are notified once per period when spending reaches each level.'
              : 'Notifications are off; reached levels are still recorded.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[...b.alertThresholds, EXCEEDED_LEVEL].map((level) => (
              <Badge
                key={level}
                variant={crossed.has(level) ? (level === EXCEEDED_LEVEL ? 'danger' : 'warning') : 'outline'}
              >
                {level === EXCEEDED_LEVEL ? 'Over 100%' : `${level}%`}
                {crossed.has(level) && ' ✓'}
              </Badge>
            ))}
          </div>
          {alerts.length === 0 ? (
            <EmptyState variant="inline" icon={BellRing} title="No alerts yet" />
          ) : (
            <ul className="divide-y">
              {alerts.map((a) => (
                <li
                  key={`${a.periodStart}-${a.level}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-sm"
                >
                  <span className="font-medium">{levelLabel(a.level)}</span>
                  <span className="money text-muted-foreground">
                    {formatMoney(a.spentMinor, currency)} spent ·{' '}
                    {formatDateTime(a.triggeredAt, dateFormat, env.timeZone)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
