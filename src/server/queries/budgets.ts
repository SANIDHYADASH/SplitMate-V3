import 'server-only';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import type { BudgetPeriod } from '@/lib/domain/budgets';
import { uuidSchema } from '@/lib/validation/workspaces';
import { throwQueryError, validWorkspaceId } from '@/server/queries/workspaces';

export type BudgetSummary = {
  id: string;
  scope: 'workspace' | 'personal';
  workspaceId: string | null;
  ownerUserId: string | null;
  name: string;
  description: string | null;
  amountMinor: number;
  period: BudgetPeriod;
  startDate: string;
  endDate: string | null;
  isRecurring: boolean;
  alertThresholds: number[];
  notify: boolean;
  archivedAt: string | null;
  updatedAt: string;
  categoryIds: string[];
  periodStart: string;
  periodEnd: string;
  spentMinor: number;
  txCount: number;
};

type Row = {
  id: string;
  scope: 'workspace' | 'personal';
  workspace_id: string | null;
  owner_user_id: string | null;
  name: string;
  description: string | null;
  amount_minor: number;
  period: BudgetPeriod;
  start_date: string;
  end_date: string | null;
  is_recurring: boolean;
  alert_thresholds: number[];
  notify: boolean;
  archived_at: string | null;
  updated_at: string;
  category_ids: string[];
  period_start: string;
  period_end: string;
  spent_minor: number;
  tx_count: number;
};

function toSummary(r: Row): BudgetSummary {
  return {
    id: r.id,
    scope: r.scope,
    workspaceId: r.workspace_id,
    ownerUserId: r.owner_user_id,
    name: r.name,
    description: r.description,
    amountMinor: r.amount_minor,
    period: r.period,
    startDate: r.start_date,
    endDate: r.end_date,
    isRecurring: r.is_recurring,
    alertThresholds: r.alert_thresholds,
    notify: r.notify,
    archivedAt: r.archived_at,
    updatedAt: r.updated_at,
    categoryIds: r.category_ids ?? [],
    periodStart: r.period_start,
    periodEnd: r.period_end,
    spentMinor: r.spent_minor,
    txCount: r.tx_count,
  };
}

/**
 * Budgets the caller can see with progress for the window containing `asOf` (the caller's "today").
 * With `workspaceId`: that workspace's budgets plus the caller's personal budgets limited to it.
 */
export async function listBudgets(opts: {
  asOf: string;
  workspaceId?: string;
  includeArchived?: boolean;
}): Promise<BudgetSummary[]> {
  if (opts.workspaceId) validWorkspaceId(opts.workspaceId);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('list_budgets', {
    p_workspace_id: opts.workspaceId,
    p_as_of: opts.asOf,
    p_include_archived: opts.includeArchived ?? false,
  });
  if (error) throwQueryError('budgets', error);
  return (data as Row[]).map(toSummary);
}

/** One budget (archived included) or the 404 page. */
export async function getBudget(budgetId: string, asOf: string): Promise<BudgetSummary> {
  if (!uuidSchema.safeParse(budgetId).success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('list_budgets', { p_budget_id: budgetId, p_as_of: asOf });
  if (error) throwQueryError('budget', error);
  const row = (data as Row[])[0];
  if (!row) notFound();
  return toSummary(row);
}

export type BudgetHistoryEntry = {
  periodStart: string;
  periodEnd: string;
  amountMinor: number;
  spentMinor: number;
  txCount: number;
};

/** Planned vs actual for the latest `periods` windows, newest first. */
export async function getBudgetHistory(
  budgetId: string,
  asOf: string,
  periods = 6,
): Promise<BudgetHistoryEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('budget_history', {
    p_budget_id: budgetId,
    p_as_of: asOf,
    p_periods: periods,
  });
  if (error) throwQueryError('budget history', error);
  return data.map((h) => ({
    periodStart: h.period_start,
    periodEnd: h.period_end,
    amountMinor: h.amount_minor,
    spentMinor: h.spent_minor,
    txCount: h.tx_count,
  }));
}

export type BudgetAlert = { level: number; periodStart: string; spentMinor: number; triggeredAt: string };

/** Alerts recorded for a budget, newest first (RLS: visible with the budget). */
export async function listBudgetAlerts(budgetId: string, limit = 20): Promise<BudgetAlert[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('budget_alerts')
    .select('level, period_start, spent_minor, triggered_at')
    .eq('budget_id', budgetId)
    .order('triggered_at', { ascending: false })
    .order('level', { ascending: false })
    .limit(limit);
  if (error) throwQueryError('budget alerts', error);
  return data.map((a) => ({
    level: a.level,
    periodStart: a.period_start,
    spentMinor: a.spent_minor,
    triggeredAt: a.triggered_at,
  }));
}

export type BudgetSpendingItem = {
  categoryId: string;
  name: string;
  color: string;
  icon: string;
  workspaceId: string;
  amountMinor: number;
  count: number;
};

/** Category breakdown of what counted toward a budget in a window (same attribution as its progress). */
export async function getBudgetBreakdown(
  budgetId: string,
  from: string,
  to: string,
): Promise<BudgetSpendingItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('budget_breakdown', {
    p_budget_id: budgetId,
    p_from: from,
    p_to: to,
  });
  if (error) throwQueryError('budget breakdown', error);
  return data.map((c) => ({
    categoryId: c.category_id,
    name: c.category_name,
    color: c.color,
    icon: c.icon,
    workspaceId: c.workspace_id,
    amountMinor: c.spent_minor,
    count: c.tx_count,
  }));
}

export type BudgetCategory = {
  id: string;
  workspaceId: string;
  name: string;
  icon: string;
  color: string;
  archived: boolean;
};

/** Categories of several workspaces in one query (budget forms and labels), RLS-limited to my workspaces. */
export async function listCategoriesByWorkspace(
  workspaceIds: string[],
): Promise<Map<string, BudgetCategory[]>> {
  const result = new Map<string, BudgetCategory[]>(workspaceIds.map((id) => [id, []]));
  if (workspaceIds.length === 0) return result;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expense_categories')
    .select('id, workspace_id, name, icon, color, archived_at')
    .in('workspace_id', workspaceIds)
    .order('sort_order')
    .order('name');
  if (error) throwQueryError('categories', error);
  for (const c of data) {
    result.get(c.workspace_id)?.push({
      id: c.id,
      workspaceId: c.workspace_id,
      name: c.name,
      icon: c.icon,
      color: c.color,
      archived: c.archived_at !== null,
    });
  }
  return result;
}
