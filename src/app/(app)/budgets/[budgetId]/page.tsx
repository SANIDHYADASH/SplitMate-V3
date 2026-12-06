import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { loadBudgetEnv } from '@/components/features/budgets/budget-data';
import { BudgetDetail } from '@/components/features/budgets/budget-detail';
import { todayIn } from '@/lib/format/date';
import { getBudget, getBudgetBreakdown, getBudgetHistory, listBudgetAlerts } from '@/server/queries/budgets';
import { getMyPreferences } from '@/server/queries/expenses';

export async function generateMetadata({ params }: PageProps<'/budgets/[budgetId]'>): Promise<Metadata> {
  const { budgetId } = await params;
  const prefs = await getMyPreferences();
  const budget = await getBudget(budgetId, todayIn(prefs.timeZone));
  return { title: budget.name };
}

export default async function PersonalBudgetPage({ params }: PageProps<'/budgets/[budgetId]'>) {
  const { budgetId } = await params;
  const env = await loadBudgetEnv();
  const budget = await getBudget(budgetId, env.today);
  if (budget.scope === 'workspace') redirect(`/w/${budget.workspaceId}/budgets/${budget.id}`);

  const [history, breakdown, alerts] = await Promise.all([
    getBudgetHistory(budget.id, env.today),
    getBudgetBreakdown(budget.id, budget.periodStart, budget.periodEnd),
    listBudgetAlerts(budget.id),
  ]);
  // Personal budgets are visible to their owner only; a limiting workspace that is archived makes them read-only.
  const limitedTo = budget.workspaceId ? env.workspaces.get(budget.workspaceId) : undefined;
  const canEdit = !limitedTo?.archivedAt;

  return (
    <BudgetDetail
      budget={budget}
      env={env}
      history={history}
      breakdown={breakdown}
      alerts={alerts}
      canEdit={canEdit}
      listHref="/budgets"
      headingLevel="h1"
    />
  );
}
