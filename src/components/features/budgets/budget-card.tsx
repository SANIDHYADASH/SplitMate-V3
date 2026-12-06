import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { ProgressMeter } from '@/components/shared/progress-meter';
import {
  PERIOD_LABELS,
  STATUS_LABELS,
  budgetPace,
  budgetStatus,
  percentUsed,
  type BudgetStatus,
} from '@/lib/domain/budgets';
import { formatMoney, type CurrencyFormat } from '@/lib/domain/money';
import { formatDay } from '@/lib/format/date';
import { cn } from '@/lib/utils';
import type { BudgetSummary } from '@/server/queries/budgets';

const STATUS_VARIANT: Record<BudgetStatus, 'success' | 'soft' | 'warning' | 'danger'> = {
  on_track: 'success',
  notice: 'soft',
  caution: 'warning',
  warning: 'warning',
  reached: 'warning',
  exceeded: 'danger',
};

const STATUS_COLOR: Record<BudgetStatus, string> = {
  on_track: 'var(--primary)',
  notice: 'var(--primary)',
  caution: 'var(--warning)',
  warning: 'var(--warning)',
  reached: 'var(--warning)',
  exceeded: 'var(--destructive)',
};

export function BudgetStatusBadge({ spentMinor, amountMinor }: { spentMinor: number; amountMinor: number }) {
  const status = budgetStatus(spentMinor, amountMinor);
  return <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABELS[status]}</Badge>;
}

/** Fill colour of a budget meter for the spending level. */
export function budgetMeterColor(spentMinor: number, amountMinor: number): string {
  return STATUS_COLOR[budgetStatus(spentMinor, amountMinor)];
}

export function windowLabel(start: string, end: string, dateFormat: string): string {
  return start === end
    ? formatDay(start, dateFormat)
    : `${formatDay(start, dateFormat)} – ${formatDay(end, dateFormat)}`;
}

/** "Monthly · repeats" / "Weekly · once" / "Custom dates". */
export function scheduleLabel(b: Pick<BudgetSummary, 'period' | 'isRecurring'>): string {
  if (b.period === 'custom') return 'Custom dates';
  return `${PERIOD_LABELS[b.period]} · ${b.isRecurring ? 'repeats' : 'once'}`;
}

export function BudgetCard({
  budget: b,
  href,
  currency,
  today,
  dateFormat,
  context,
}: {
  budget: BudgetSummary;
  href: string;
  currency: CurrencyFormat;
  today: string;
  dateFormat: string;
  /** Where the budget applies, e.g. workspace name or "All workspaces". */
  context?: string;
}) {
  const left = b.amountMinor - b.spentMinor;
  const pace = budgetPace({ start: b.periodStart, end: b.periodEnd }, today, b.spentMinor, b.amountMinor);
  const upcoming = today < b.periodStart;
  const ended = today > b.periodEnd;
  const archived = b.archivedAt !== null;

  return (
    <Link
      href={href}
      className={cn(
        'group flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-elev-1 transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:p-5',
        archived && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="truncate font-semibold">{b.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {[context, scheduleLabel(b)].filter(Boolean).join(' · ')}
          </p>
        </div>
        {archived ? (
          <Badge variant="outline">Archived</Badge>
        ) : (
          <BudgetStatusBadge spentMinor={b.spentMinor} amountMinor={b.amountMinor} />
        )}
        <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>

      <ProgressMeter
        label={`${b.name}: ${percentUsed(b.spentMinor, b.amountMinor)}% used`}
        value={b.spentMinor}
        max={b.amountMinor}
        color={budgetMeterColor(b.spentMinor, b.amountMinor)}
        valueLabel={`${formatMoney(b.spentMinor, currency)} of ${formatMoney(b.amountMinor, currency)}`}
      />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>{windowLabel(b.periodStart, b.periodEnd, dateFormat)}</span>
        <span className={cn('money font-medium', left < 0 ? 'text-destructive' : 'text-foreground')}>
          {left < 0 ? `${formatMoney(-left, currency)} over` : `${formatMoney(left, currency)} left`}
          {!archived && !upcoming && !ended && pace.dailyAllowanceMinor !== null && left > 0 && (
            <span className="font-normal text-muted-foreground">
              {' '}
              · {formatMoney(pace.dailyAllowanceMinor, currency)}/day
            </span>
          )}
          {upcoming && <span className="font-normal text-muted-foreground"> · starts soon</span>}
          {ended && <span className="font-normal text-muted-foreground"> · ended</span>}
        </span>
      </div>
    </Link>
  );
}
