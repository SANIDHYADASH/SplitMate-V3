import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadBudgetEnv } from '@/components/features/budgets/budget-data';
import { BudgetDetail } from '@/components/features/budgets/budget-detail';
import { getBudget, getBudgetBreakdown, getBudgetHistory, listBudgetAlerts } from '@/server/queries/budgets';
import { getMyPreferences } from '@/server/queries/expenses';
import { getWorkspaceContext } from '@/server/queries/workspaces';
import { todayIn } from '@/lib/format/date';

export async function generateMetadata({
  params,
}: PageProps<'/w/[workspaceId]/budgets/[budgetId]'>): Promise<Metadata> {
  const { budgetId } = await params;
  const prefs = await getMyPreferences();
  const budget = await getBudget(budgetId, todayIn(prefs.timeZone));
  return { title: budget.name };
}

export default async function WorkspaceBudgetPage({
  params,
}: PageProps<'/w/[workspaceId]/budgets/[budgetId]'>) {
  const { workspaceId, budgetId } = await params;
  const [ctx, env] = await Promise.all([getWorkspaceContext(workspaceId), loadBudgetEnv()]);
  const budget = await getBudget(budgetId, env.today);
  if (budget.workspaceId !== workspaceId) notFound();

  const [history, breakdown, alerts] = await Promise.all([
    getBudgetHistory(budget.id, env.today),
    getBudgetBreakdown(budget.id, budget.periodStart, budget.periodEnd),
    listBudgetAlerts(budget.id),
  ]);
  const canEdit = !ctx.archived && (budget.scope === 'personal' || ctx.can.manage_budgets);

  return (
    <BudgetDetail
      budget={budget}
      env={env}
      history={history}
      breakdown={breakdown}
      alerts={alerts}
      canEdit={canEdit}
      listHref={`/w/${workspaceId}/budgets`}
      headingLevel="h2"
    />
  );
}
