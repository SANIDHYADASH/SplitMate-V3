import { formatMoney, formatMoneyCompact, type CurrencyFormat } from '@/lib/domain/money';
import { shareOf } from '@/lib/domain/insights';
import { cn } from '@/lib/utils';

export type ChartPoint = { key: string; label: string; valueMinor: number };

/** Round a positive integer up to a "nice" axis maximum (1, 2, 2.5, 5 × 10ⁿ). Display only. */
export function niceCeiling(value: number): number {
  if (value <= 0) return 0;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    const candidate = Math.ceil(step * magnitude);
    if (candidate >= value) return candidate;
  }
  return value;
}

/**
 * Responsive column chart rendered with CSS only (no client JS), so it works in server components,
 * prints cleanly and follows the theme tokens. The last column is highlighted as "current".
 * Values are shown on hover/focus; a visually hidden table carries the data for screen readers.
 */
export function ColumnChart({
  data,
  currency,
  caption,
  className,
}: {
  data: ChartPoint[];
  currency: CurrencyFormat;
  caption: string;
  className?: string;
}) {
  const max = niceCeiling(Math.max(0, ...data.map((d) => d.valueMinor)));
  const ticks = max > 0 ? [max, Math.round(max / 2), 0] : [];
  const lastIndex = data.length - 1;

  return (
    <figure className={cn('w-full', className)}>
      <div className="flex gap-3">
        {/* Y axis */}
        <div
          aria-hidden
          className="flex h-44 shrink-0 flex-col justify-between pb-6 text-right text-[11px] text-muted-foreground tabular-nums sm:h-52"
        >
          {ticks.map((t, i) => (
            <span key={i} className="-translate-y-1/2 leading-none first:translate-y-0 last:translate-y-0">
              {formatMoneyCompact(t, currency)}
            </span>
          ))}
        </div>
        {/* Plot */}
        <div aria-hidden className="relative h-44 min-w-0 flex-1 sm:h-52">
          <div className="absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className={cn('border-t', i === 2 ? 'border-border' : 'border-dashed border-border/70')}
              />
            ))}
          </div>
          <div className="absolute inset-0 flex items-end gap-2 sm:gap-4">
            {data.map((d, i) => {
              const height = max > 0 ? shareOf(d.valueMinor, max) : 0;
              const current = i === lastIndex;
              return (
                <div
                  key={d.key}
                  className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                  title={`${d.label}: ${formatMoney(d.valueMinor, currency)}`}
                >
                  <div className="relative flex w-full flex-1 items-end justify-center pb-0">
                    <span
                      className={cn(
                        'pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-md bg-foreground px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-background tabular-nums opacity-0 shadow-elev-2 transition-opacity group-hover:opacity-100',
                        current && 'opacity-100',
                      )}
                      style={{ bottom: `calc(${height}% + 6px)` }}
                    >
                      {formatMoneyCompact(d.valueMinor, currency)}
                    </span>
                    <div
                      className={cn(
                        'w-full max-w-12 origin-bottom rounded-t-md bg-linear-to-t transition-[height,opacity] duration-500 motion-safe:animate-grow-y',
                        current
                          ? 'from-primary to-chart-5 shadow-[0_-4px_16px_-6px_var(--primary)]'
                          : 'from-primary/20 to-primary/45 group-hover:from-primary/40 group-hover:to-chart-5/60 dark:from-primary/25 dark:to-primary/50',
                        d.valueMinor > 0 && height === 0 && 'min-h-0.5',
                      )}
                      style={{ height: `${height}%`, animationDelay: `${i * 45}ms` }}
                    />
                  </div>
                  <span
                    className={cn(
                      'mt-2 h-4 truncate text-[11px] leading-4',
                      current ? 'font-semibold text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.key}>
              <th scope="row">{d.label}</th>
              <td>{formatMoney(d.valueMinor, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export type Segment = { key: string; label: string; valueMinor: number; color: string };

/** Single stacked bar showing how a total divides into segments (e.g. categories). */
export function StackedBar({
  segments,
  total,
  label,
}: {
  segments: Segment[];
  total: number;
  label: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className="flex h-3 w-full origin-left gap-0.5 overflow-hidden rounded-full bg-muted motion-safe:animate-grow-x"
    >
      {segments.map((s) => {
        const pct = total > 0 ? (s.valueMinor * 100) / total : 0;
        return pct > 0 ? (
          <div
            key={s.key}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${pct}%`, backgroundColor: s.color }}
            title={s.label}
          />
        ) : null;
      })}
    </div>
  );
}

/** Tiny trend bars for list rows. Decorative – pair it with a textual figure. */
export function Sparkbars({ values, className }: { values: number[]; className?: string }) {
  const max = Math.max(0, ...values);
  const last = values.length - 1;
  return (
    <div aria-hidden className={cn('flex h-8 items-end gap-0.5', className)}>
      {values.map((v, i) => (
        <div
          key={i}
          className={cn(
            'w-1.5 origin-bottom rounded-sm motion-safe:animate-grow-y',
            i === last ? 'bg-linear-to-t from-primary to-chart-5' : 'bg-primary/25 dark:bg-primary/30',
          )}
          style={{
            height: `${max > 0 ? Math.max(8, shareOf(v, max)) : 8}%`,
            animationDelay: `${i * 30}ms`,
          }}
        />
      ))}
    </div>
  );
}
