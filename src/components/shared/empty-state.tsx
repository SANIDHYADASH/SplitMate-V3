import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = 'card',
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  /** `card` stands alone on a page; `inline` sits inside an existing card. */
  variant?: 'card' | 'inline';
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-500',
        variant === 'card'
          ? 'rounded-xl border border-dashed border-primary/20 bg-linear-to-b from-primary/[0.04] to-card/60 px-6 py-14 sm:py-16'
          : 'px-4 py-10',
        className,
      )}
    >
      <div aria-hidden className="relative mb-5">
        <div className="absolute inset-0 -m-3 rounded-3xl bg-linear-to-br from-primary/15 to-chart-5/15 blur-md" />
        <div className="relative flex size-12 items-center justify-center rounded-2xl bg-linear-to-br from-primary to-chart-5 text-primary-foreground shadow-elev-2 ring-1 ring-white/20">
          <Icon className="size-5.5" />
        </div>
      </div>
      <h3 className="text-title">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm text-balance text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-6 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
