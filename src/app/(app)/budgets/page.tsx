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

export const metadata: Metadata = { title: 'Budgets' };

export default async function BudgetsPage({ searchParams }: PageProps<'/budgets'>) {
  const showArchived = (await searchParams).show === 'archived';
  const env = await loadBudgetEnv();
  const all = await listBudgets({ asOf: env.today, includeArchived: showArchived });
  const budgets = all.filter((b) => (b.archivedAt !== null) === showArchived);

  const createButton = (
    <BudgetFormDialog
      mode={{ kind: 'create', scopes: ['personal'] }}
      workspaces={env.workspaceOptions}
      personalCurrencySymbol={env.personalCurrency.symbol}
      today={env.today}
      trigger={
        <Button>
          <Plus className="size-4" /> New personal budget
        </Button>
      }
    />
  );
  const { over, close } = budgetOverview(budgets);
  const personal = budgets.filter((b) => b.scope === 'personal');
  const workspaceIds = [
    ...new Set(budgets.filter((b) => b.scope === 'workspace').map((b) => b.workspaceId!)),
  ];
  const wsName = (id: string | null) =>
    id ? (env.workspaces.get(id)?.name ?? 'Workspace') : 'All workspaces';

  return (
    <div className="space-y-8">
      <PageHeader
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
              : 'Spending limits for you and your workspaces.'
        }
        actions={
          <>
            <ArchivedToggle
              href={showArchived ? '/budgets' : '/budgets?show=archived'}
              showing={showArchived}
            />
            {!showArchived && createButton}
          </>
        }
      />
      {budgets.length === 0 ? (
        <NoBudgets
          archived={showArchived}
          action={createButton}
          description="A personal budget tracks your own share of expenses – across all workspaces or in one. Workspace budgets are created from a workspace’s Budgets tab."
        />
      ) : (
        <BudgetSections
          env={env}
          hrefFor={(b) =>
            b.scope === 'workspace' ? `/w/${b.workspaceId}/budgets/${b.id}` : `/budgets/${b.id}`
          }
          contextFor={(b) => (b.scope === 'personal' ? wsName(b.workspaceId) : undefined)}
          sections={[
            {
              id: 'personal',
              title: 'Your budgets',
              description: 'Your share of each expense. Visible only to you.',
              budgets: personal,
            },
            ...workspaceIds
              .map((id) => ({
                id,
                title: wsName(id),
                description: 'Workspace budget · full expense amounts',
                budgets: budgets.filter((b) => b.scope === 'workspace' && b.workspaceId === id),
              }))
              .sort((a, b) => a.title.localeCompare(b.title)),
          ]}
        />
      )}
    </div>
  );
}
