import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type StatTone = 'primary' | 'teal' | 'amber' | 'rose' | 'violet' | 'success' | 'warning' | 'danger';

const TONES: Record<StatTone, { chip: string; glow: string }> = {
  primary: { chip: 'bg-primary/12 text-primary', glow: 'bg-primary' },
  teal: { chip: 'bg-chart-2/15 text-[oklch(0.5_0.1_185)] dark:text-chart-2', glow: 'bg-chart-2' },
  amber: { chip: 'bg-chart-3/20 text-[oklch(0.55_0.13_70)] dark:text-chart-3', glow: 'bg-chart-3' },
  rose: { chip: 'bg-chart-4/12 text-chart-4', glow: 'bg-chart-4' },
  violet: { chip: 'bg-chart-5/12 text-chart-5', glow: 'bg-chart-5' },
  success: { chip: 'bg-success/12 text-success', glow: 'bg-success' },
  warning: { chip: 'bg-warning/20 text-warning-foreground dark:text-warning', glow: 'bg-warning' },
  danger: { chip: 'bg-destructive/10 text-destructive', glow: 'bg-destructive' },
};

/** Compact KPI tile: label, headline figure, optional trend chip and supporting line. */
export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  change,
  accent = false,
  tone = 'primary',
  className,
}: {
  label: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  hint?: React.ReactNode;
  /** Whole-number % change vs the previous period; null hides the chip. */
  change?: { percent: number | null; label: string };
  /** Highlights the primary KPI of a row. */
  accent?: boolean;
  /** Colour of the icon chip and the corner glow. */
  tone?: StatTone;
  className?: string;
}) {
  const colours = TONES[tone];
  return (
    <div
      className={cn(
        'group relative flex h-full min-w-0 flex-col gap-3 overflow-hidden rounded-xl border bg-card p-4 shadow-elev-2 transition-[box-shadow,transform,border-color] duration-300 hover:-translate-y-0.5 hover:shadow-elev-3 sm:p-5',
        accent &&
          'border-primary/25 bg-linear-to-br from-primary/[0.09] via-card to-chart-5/[0.06] dark:from-primary/20',
        className,
      )}
    >
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute -top-10 -right-10 size-28 rounded-full opacity-[0.08] blur-2xl transition-opacity duration-300 group-hover:opacity-[0.16] dark:opacity-[0.14]',
          colours.glow,
        )}
      />
      <div className="relative flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm leading-snug font-medium text-muted-foreground sm:pt-1.5">{label}</p>
        {Icon && (
          <span
            className={cn(
              'hidden size-8 shrink-0 items-center justify-center rounded-lg transition-transform duration-300 group-hover:scale-110 sm:flex',
              colours.chip,
            )}
          >
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <p className="money relative truncate text-xl leading-none font-semibold tracking-tight sm:text-2xl">
        {value}
      </p>
      {(change || hint) && (
        <div className="relative flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {change && change.percent !== null && <ChangeChip percent={change.percent} />}
          {change && change.percent !== null && <span>{change.label}</span>}
          {hint && <span className="line-clamp-2 min-w-0">{hint}</span>}
        </div>
      )}
    </div>
  );
}

/** Neutral direction chip – spending going up is not inherently good or bad. */
export function ChangeChip({ percent }: { percent: number }) {
  const Icon = percent > 0 ? ArrowUpRight : percent < 0 ? ArrowDownRight : Minus;
  return (
    <span className="inline-flex items-center gap-0.5 rounded-full bg-muted px-1.5 py-0.5 font-medium text-foreground tabular-nums">
      <Icon className="size-3" aria-hidden />
      <span className="sr-only">{percent > 0 ? 'Up' : percent < 0 ? 'Down' : 'No change'}</span>
      {Math.abs(percent)}%
    </span>
  );
}
