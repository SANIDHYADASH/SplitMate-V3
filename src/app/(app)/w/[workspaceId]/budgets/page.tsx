import type { Metadata } from 'next';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/shared/page-header';
import { loadBudgetEnv } from '@/components/features/budgets/budget-data';
import { BudgetFormDialog } from '@/components/features/budgets/budget-form-dialog';
import {
  ArchivedToggle,
  BudgetSections,
  budgetOverview,
  NoBudgets,
} from '@/components/features/budgets/budget-list';
import { listBudgets } from '@/server/queries/budgets';
import { getWorkspaceContext } from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Budgets' };

export default async function WorkspaceBudgetsPage({
  params,
  searchParams,
}: PageProps<'/w/[workspaceId]/budgets'>) {
  const { workspaceId } = await params;
  const showArchived = (await searchParams).show === 'archived';
  const [ctx, env] = await Promise.all([getWorkspaceContext(workspaceId), loadBudgetEnv()]);
  const all = await listBudgets({ asOf: env.today, workspaceId, includeArchived: showArchived });
  const budgets = all.filter((b) => (b.archivedAt !== null) === showArchived);
  const base = `/w/${workspaceId}/budgets`;

  const scopes: Array<'workspace' | 'personal'> = ctx.can.manage_budgets
    ? ['workspace', 'personal']
    : ['personal'];
  const createButton = !ctx.archived && (
    <BudgetFormDialog
      mode={{ kind: 'create', scopes, workspaceId }}
      workspaces={env.workspaceOptions}
      personalCurrencySymbol={env.personalCurrency.symbol}
      today={env.today}
      trigger={
        <Button>
          <Plus className="size-4" /> New budget
        </Button>
      }
    />
  );
  const { over, close } = budgetOverview(budgets);

  return (
    <div className="space-y-8">
      <PageHeader
        as="h2"
        title={showArchived ? 'Archived budgets' : 'Budgets'}
        description={
          showArchived
            ? 'Archived budgets keep their history but no longer track spending.'
            : budgets.length > 0
              ? [
                  `${budgets.length} active`,
                  over > 0 && `${over} over budget`,
                  close > 0 && `${close} at 90% or more`,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'Set spending limits for this workspace or for your own share.'
        }
        actions={
          <>
            <ArchivedToggle href={showArchived ? base : `${base}?show=archived`} showing={showArchived} />
            {!showArchived && createButton}
          </>
        }
      />
      {budgets.length === 0 ? (
        <NoBudgets
          archived={showArchived}
          action={createButton || undefined}
          description={
            ctx.can.manage_budgets
              ? 'Track the whole workspace against a weekly, monthly or yearly limit, or just your own share.'
              : 'Track your own share of this workspace’s expenses. Admins can add workspace budgets.'
          }
        />
      ) : (
        <BudgetSections
          env={env}
          hrefFor={(b) => `${base}/${b.id}`}
          sections={[
            {
              id: 'workspace',
              title: 'Workspace budgets',
              description: 'Full expense amounts, shared with every member.',
              budgets: budgets.filter((b) => b.scope === 'workspace'),
            },
            {
              id: 'personal',
              title: 'Your budgets',
              description: 'Only your share of each expense. Visible only to you.',
              budgets: budgets.filter((b) => b.scope === 'personal'),
            },
          ]}
        />
      )}
    </div>
  );
}
