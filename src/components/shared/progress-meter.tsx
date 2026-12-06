import { meterStatus, shareOf, type MeterStatus } from '@/lib/domain/insights';
import { cn } from '@/lib/utils';

const FILL: Record<MeterStatus, string> = {
  ok: 'bg-linear-to-r from-primary to-chart-5',
  warning: 'bg-linear-to-r from-chart-3 to-warning',
  over: 'bg-linear-to-r from-chart-4 to-destructive',
  complete: 'bg-linear-to-r from-chart-2 to-success',
};

/**
 * Accessible horizontal progress bar. With `tone="status"` the fill colour follows `meterStatus`;
 * `color` paints a fixed colour (e.g. a category colour) instead.
 */
export function ProgressMeter({
  value,
  max,
  label,
  valueLabel,
  tone = 'status',
  color,
  warnAt,
  size = 'md',
  className,
}: {
  value: number;
  max: number;
  label: string;
  /** Human readable value, e.g. "₹4,200 of ₹5,000". Shown above the bar when provided. */
  valueLabel?: React.ReactNode;
  tone?: 'status' | 'primary' | 'muted';
  color?: string;
  warnAt?: number;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const status = meterStatus(value, max, warnAt);
  const pct = shareOf(value, max);
  const fill =
    color !== undefined
      ? undefined
      : tone === 'status'
        ? FILL[status]
        : tone === 'muted'
          ? 'bg-muted-foreground/50'
          : 'bg-linear-to-r from-primary to-chart-5';

  return (
    <div className={cn('space-y-1.5', className)}>
      {valueLabel !== undefined && (
        <div className="flex items-baseline justify-between gap-3 text-sm">
          <span className="min-w-0 truncate font-medium">{label}</span>
          <span className="money shrink-0 text-muted-foreground">{valueLabel}</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={typeof valueLabel === 'string' ? valueLabel : `${pct}%`}
        className={cn('w-full overflow-hidden rounded-full bg-muted', size === 'sm' ? 'h-1.5' : 'h-2')}
      >
        <div
          className={cn(
            'h-full origin-left rounded-full transition-[width] duration-500 ease-out motion-safe:animate-grow-x',
            fill,
          )}
          style={{ width: `${status === 'over' ? 100 : pct}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}
