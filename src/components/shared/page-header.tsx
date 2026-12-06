import { cn } from '@/lib/utils';

/**
 * Page title block. Top-level pages render an h1; pages nested under a layout that already owns the
 * h1 (e.g. a workspace) pass `as="h2"`.
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  as: Heading = 'h1',
  className,
}: {
  title: string;
  description?: React.ReactNode;
  eyebrow?: React.ReactNode;
  actions?: React.ReactNode;
  as?: 'h1' | 'h2';
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="min-w-0 space-y-1.5">
        {eyebrow && <p className="eyebrow text-primary">{eyebrow}</p>}
        <Heading
          className={cn(
            'truncate',
            Heading === 'h1' ? 'text-display text-gradient pb-0.5' : 'text-xl font-semibold tracking-tight',
          )}
        >
          {title}
        </Heading>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
