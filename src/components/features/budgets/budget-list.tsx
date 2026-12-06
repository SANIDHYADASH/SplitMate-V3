import Link from 'next/link';
import { Archive, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared/empty-state';
import { Stagger } from '@/components/shared/motion';
import type { BudgetSummary } from '@/server/queries/budgets';
import { BudgetCard } from './budget-card';
import type { BudgetEnv } from './budget-data';

export type BudgetSection = {
  id: string;
  title: string;
  description?: string;
  budgets: BudgetSummary[];
};

/** Grids of budget cards grouped into titled sections; empty sections are skipped. */
export function BudgetSections({
  sections,
  env,
  hrefFor,
  contextFor,
}: {
  sections: BudgetSection[];
  env: BudgetEnv;
  hrefFor: (b: BudgetSummary) => string;
  contextFor?: (b: BudgetSummary) => string | undefined;
}) {
  return (
    <>
      {sections
        .filter((s) => s.budgets.length > 0)
        .map((s) => (
          <section key={s.id} className="space-y-3" aria-labelledby={`budgets-${s.id}`}>
            <div className="space-y-0.5">
              <h2 id={`budgets-${s.id}`} className="text-base font-semibold">
                {s.title}
              </h2>
              {s.description && <p className="text-sm text-muted-foreground">{s.description}</p>}
            </div>
            <Stagger className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" itemClassName="min-w-0 *:h-full">
              {s.budgets.map((b) => (
                <BudgetCard
                  key={b.id}
                  budget={b}
                  href={hrefFor(b)}
                  currency={env.currencyFor(b.workspaceId)}
                  today={env.today}
                  dateFormat={env.dateFormat}
                  context={contextFor?.(b)}
                />
              ))}
            </Stagger>
          </section>
        ))}
    </>
  );
}

/** "3 over budget · 2 close to the limit" – counts for the active budgets. */
export function budgetOverview(budgets: BudgetSummary[]): { over: number; close: number; onTrack: number } {
  let over = 0;
  let close = 0;
  for (const b of budgets) {
    if (b.spentMinor > b.amountMinor) over += 1;
    else if (BigInt(b.spentMinor) * 100n >= 90n * BigInt(b.amountMinor)) close += 1;
  }
  return { over, close, onTrack: budgets.length - over - close };
}

export function ArchivedToggle({ href, showing }: { href: string; showing: boolean }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <Link href={href}>
        {showing ? <Target className="size-4" /> : <Archive className="size-4" />}
        {showing ? 'Active budgets' : 'Archived'}
      </Link>
    </Button>
  );
}

export function NoBudgets({
  archived,
  action,
  description,
}: {
  archived: boolean;
  action?: React.ReactNode;
  description: string;
}) {
  return archived ? (
    <EmptyState icon={Archive} title="No archived budgets" description="Budgets you archive appear here." />
  ) : (
    <EmptyState icon={Target} title="No budgets yet" description={description} action={action} />
  );
}
