import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireUserId } from '@/lib/auth/session';
import {
  previousPeriod,
  summariseRange,
  summariseSpending,
  windowStart,
  type RangeSummary,
  type SpendingRow,
  type SpendingSummary,
} from '@/lib/domain/insights';
import type { Bucket, DateRange } from '@/lib/reports/filters';
import { todayIn } from '@/lib/format/date';
import { getMyPreferences } from '@/server/queries/expenses';
import { throwQueryError, validWorkspaceId } from '@/server/queries/workspaces';

/** Months shown in spending trends (current month included). */
export const TREND_MONTHS = 6;
const PAGE_SIZE = 1000;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

/** The current user's participant ids across all their workspaces (RLS-scoped). */
const myParticipantIds = cache(async (): Promise<string[]> => {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { data, error } = await supabase.from('participants').select('id').eq('user_id', userId);
  if (error) throwQueryError('your participants', error);
  return data.map((p) => p.id);
});

/**
 * Live expenses dated on/after `from` in the given workspaces, with the caller's own share embedded.
 * Pages through the result so PostgREST's row cap never truncates totals.
 */
async function loadSpendingRows(
  workspaceIds: string[],
  from: string,
  mine: string[],
  to?: string,
): Promise<SpendingRow[]> {
  if (workspaceIds.length === 0) return [];
  const supabase = await createClient();
  const rows: SpendingRow[] = [];
  let total: number | null = null;

  while (total === null || rows.length < total) {
    const offset = rows.length;
    const withCount: boolean = total === null;
    // Only the caller's own split rows are embedded (an empty list means "not part of this expense").
    const { data, error, count } = await supabase
      .from('expenses')
      .select(
        'id, workspace_id, amount_minor, expense_date, category_id, paid_by_participant_id, expense_splits!expense_splits_expense_fkey(share_minor, participant_id)',
        { count: withCount ? 'exact' : undefined },
      )
      .in('workspace_id', workspaceIds)
      .eq('kind', 'expense')
      .is('deleted_at', null)
      .gte('expense_date', from)
      .lte('expense_date', to ?? '9999-12-31')
      .in('expense_splits.participant_id', mine.length > 0 ? mine : [NIL_UUID])
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throwQueryError('spending', error);
    if (withCount) total = count ?? 0;
    if (data.length === 0) break;
    for (const e of data) {
      const share = e.expense_splits[0];
      rows.push({
        workspaceId: e.workspace_id,
        amountMinor: e.amount_minor,
        expenseDate: e.expense_date,
        // Expenses always have a category (expenses_category_required); only income may not.
        categoryId: e.category_id ?? '',
        paidByParticipantId: e.paid_by_participant_id,
        myShareMinor: share ? share.share_minor : null,
      });
    }
  }
  return rows;
}

/** Spending trend + this month's breakdown for one workspace, in the workspace currency. */
export const getWorkspaceSpending = cache(async (workspaceId: string): Promise<SpendingSummary> => {
  validWorkspaceId(workspaceId);
  const [prefs, mine] = await Promise.all([getMyPreferences(), myParticipantIds()]);
  const today = todayIn(prefs.timeZone);
  const rows = await loadSpendingRows([workspaceId], windowStart(today, TREND_MONTHS), mine);
  return summariseSpending(rows, { today, months: TREND_MONTHS, myParticipantIds: new Set(mine) });
});

/**
 * Per-workspace spending (each in its own currency) for a dashboard date range, bucketed for charts,
 * with the previous equally long period's total for comparison.
 */
export async function getSpendingByWorkspace(
  workspaceIds: string[],
  range: DateRange,
  bucket: Bucket,
): Promise<Map<string, RangeSummary>> {
  const mine = await myParticipantIds();
  const rows = await loadSpendingRows(workspaceIds, previousPeriod(range).from, mine, range.to);
  const byWorkspace = new Map<string, SpendingRow[]>(workspaceIds.map((id) => [id, []]));
  for (const row of rows) byWorkspace.get(row.workspaceId)?.push(row);
  const mineSet = new Set(mine);
  return new Map(
    [...byWorkspace].map(([id, list]) => [
      id,
      summariseRange(list, { range, bucket, myParticipantIds: mineSet }),
    ]),
  );
}

export type RecentActivityItem = {
  id: string;
  workspaceId: string;
  title: string;
  amountMinor: number;
  expenseDate: string;
  createdAt: string;
};

/** Most recently recorded live expenses across the given workspaces. */
export async function listRecentActivity(workspaceIds: string[], limit = 6): Promise<RecentActivityItem[]> {
  if (workspaceIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expenses')
    .select('id, workspace_id, title, amount_minor, expense_date, created_at')
    .in('workspace_id', workspaceIds)
    .eq('kind', 'expense')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throwQueryError('recent activity', error);
  return data.map((e) => ({
    id: e.id,
    workspaceId: e.workspace_id,
    title: e.title,
    amountMinor: e.amount_minor,
    expenseDate: e.expense_date,
    createdAt: e.created_at,
  }));
}
