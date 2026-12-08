import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireUserId } from '@/lib/auth/session';
import { DEFAULT_DATE_FORMAT, DEFAULT_TIME_ZONE, type DateFormat } from '@/lib/format/date';
import { EXPENSE_PAGE_SIZE, type EntryKind, type ExpenseFilters } from '@/lib/validation/expenses';
import { uuidSchema } from '@/lib/validation/workspaces';
import type { SplitMethod } from '@/lib/domain/splits';
import type { Json } from '@/types/database';
import { throwQueryError, validWorkspaceId } from '@/server/queries/workspaces';

const RECEIPT_URL_TTL_SECONDS = 600;

export type UserPreferences = { timeZone: string; dateFormat: DateFormat; currency: string };

export const getMyPreferences = cache(async (): Promise<UserPreferences> => {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('profiles')
    .select('time_zone, date_format, preferred_currency')
    .eq('id', userId)
    .maybeSingle();
  if (error) throwQueryError('your preferences', error);
  return {
    timeZone: data?.time_zone ?? DEFAULT_TIME_ZONE,
    dateFormat: (data?.date_format as DateFormat | undefined) ?? DEFAULT_DATE_FORMAT,
    currency: data?.preferred_currency ?? 'INR',
  };
});

export type ExpenseListItem = {
  id: string;
  kind: EntryKind;
  title: string;
  amountMinor: number;
  expenseDate: string;
  categoryId: string | null;
  paymentMethodId: string | null;
  paidByParticipantId: string;
  splitMethod: SplitMethod;
  createdBy: string | null;
  createdAt: string;
  deletedAt: string | null;
  participantCount: number;
  receiptCount: number;
  myShareMinor: number | null;
};

export type ExpenseList = {
  items: ExpenseListItem[];
  totalCount: number;
  totalAmountMinor: number;
  totalIncomeMinor: number;
};

export async function listExpenses(
  workspaceId: string,
  filters: ExpenseFilters,
  pageSize = EXPENSE_PAGE_SIZE,
): Promise<ExpenseList> {
  validWorkspaceId(workspaceId);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('list_expenses', {
    p_workspace_id: workspaceId,
    p_search: filters.q || undefined,
    p_kind: filters.type ?? undefined,
    p_category_id: filters.category ?? undefined,
    p_participant_id: filters.person ?? undefined,
    p_payment_method_id: filters.method ?? undefined,
    p_date_from: filters.from ?? undefined,
    p_date_to: filters.to ?? undefined,
    p_min_amount: filters.min ?? undefined,
    p_max_amount: filters.max ?? undefined,
    p_deleted: filters.deleted,
    p_sort: filters.sort,
    p_limit: pageSize,
    p_offset: (filters.page - 1) * pageSize,
  });
  if (error) throwQueryError('expenses', error);
  const first = data[0];
  // RETURNS TABLE columns are nullable at runtime even though the generated type says otherwise.
  return {
    items: data.map((e) => ({
      id: e.id,
      kind: e.kind,
      title: e.title,
      amountMinor: e.amount_minor,
      expenseDate: e.expense_date,
      categoryId: (e.category_id as string | null) ?? null,
      paymentMethodId: (e.payment_method_id as string | null) ?? null,
      paidByParticipantId: e.paid_by_participant_id,
      splitMethod: e.split_method,
      createdBy: (e.created_by as string | null) ?? null,
      createdAt: e.created_at,
      deletedAt: (e.deleted_at as string | null) ?? null,
      participantCount: e.participant_count,
      receiptCount: e.receipt_count,
      myShareMinor: (e.my_share_minor as number | null) ?? null,
    })),
    totalCount: first?.total_count ?? 0,
    totalAmountMinor: first?.total_amount_minor ?? 0,
    totalIncomeMinor: first?.total_income_minor ?? 0,
  };
}

export type ExpenseSplitRow = {
  participantId: string;
  position: number;
  shareMinor: number;
  inputExactMinor: number | null;
  inputPercentBp: number | null;
  /** numeric(12,2) as returned by PostgREST, e.g. 1.5 */
  inputShares: number | null;
  inputAdjustmentMinor: number | null;
};

export type Receipt = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string | null;
  createdAt: string;
  url: string | null;
};

export type ExpenseDetail = {
  id: string;
  workspaceId: string;
  kind: EntryKind;
  title: string;
  description: string | null;
  notes: string | null;
  amountMinor: number;
  expenseDate: string;
  categoryId: string | null;
  paymentMethodId: string | null;
  paidByParticipantId: string;
  splitMethod: SplitMethod;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  deletedBy: string | null;
  splits: ExpenseSplitRow[];
  receipts: Receipt[];
};

/** One expense with its splits and receipts (signed URLs valid for 10 minutes); null when not visible. */
export const getExpense = cache(
  async (workspaceId: string, expenseId: string): Promise<ExpenseDetail | null> => {
    validWorkspaceId(workspaceId);
    if (!uuidSchema.safeParse(expenseId).success) return null;
    const supabase = await createClient();
    const [expenseRes, splitsRes, receiptsRes] = await Promise.all([
      supabase.from('expenses').select('*').eq('id', expenseId).eq('workspace_id', workspaceId).maybeSingle(),
      supabase
        .from('expense_splits')
        .select(
          'participant_id, position, share_minor, input_exact_minor, input_percent_bp, input_shares, input_adjustment_minor',
        )
        .eq('expense_id', expenseId)
        .order('position'),
      supabase
        .from('receipts')
        .select('id, storage_path, file_name, mime_type, size_bytes, uploaded_by, created_at')
        .eq('expense_id', expenseId)
        .order('created_at'),
    ]);
    if (expenseRes.error) throwQueryError('expense', expenseRes.error);
    if (splitsRes.error) throwQueryError('expense splits', splitsRes.error);
    if (receiptsRes.error) throwQueryError('receipts', receiptsRes.error);
    const e = expenseRes.data;
    if (!e) return null;

    const urls = new Map<string, string>();
    if (receiptsRes.data.length > 0) {
      const { data: signed, error } = await supabase.storage.from('receipts').createSignedUrls(
        receiptsRes.data.map((r) => r.storage_path),
        RECEIPT_URL_TTL_SECONDS,
      );
      if (error) console.error('[storage] could not sign receipt URLs', error.message);
      for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
    }

    return {
      id: e.id,
      workspaceId: e.workspace_id,
      kind: e.kind,
      title: e.title,
      description: e.description,
      notes: e.notes,
      amountMinor: e.amount_minor,
      expenseDate: e.expense_date,
      categoryId: e.category_id,
      paymentMethodId: e.payment_method_id,
      paidByParticipantId: e.paid_by_participant_id,
      splitMethod: e.split_method,
      createdBy: e.created_by,
      updatedBy: e.updated_by,
      createdAt: e.created_at,
      updatedAt: e.updated_at,
      deletedAt: e.deleted_at,
      deletedBy: e.deleted_by,
      splits: splitsRes.data.map((s) => ({
        participantId: s.participant_id,
        position: s.position,
        shareMinor: s.share_minor,
        inputExactMinor: s.input_exact_minor,
        inputPercentBp: s.input_percent_bp,
        inputShares: s.input_shares,
        inputAdjustmentMinor: s.input_adjustment_minor,
      })),
      receipts: receiptsRes.data.map((r) => ({
        id: r.id,
        fileName: r.file_name,
        mimeType: r.mime_type,
        sizeBytes: r.size_bytes,
        uploadedBy: r.uploaded_by,
        createdAt: r.created_at,
        url: urls.get(r.storage_path) ?? null,
      })),
    };
  },
);

export type HistoryEntry = {
  id: number;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  entityType: 'expenses' | 'expense_splits';
  action: string;
  oldData: Record<string, Json> | null;
  newData: Record<string, Json> | null;
};

const asObject = (value: Json | null | undefined): Record<string, Json> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Json>) : null;

export async function getExpenseHistory(expenseId: string): Promise<HistoryEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('expense_history', { p_expense_id: expenseId });
  if (error) throwQueryError('expense history', error);
  return data.map((h) => ({
    id: h.id,
    createdAt: h.created_at,
    actorId: (h.actor_id as string | null) ?? null,
    actorName: (h.actor_name as string | null) ?? null,
    entityType: h.entity_type === 'expense_splits' ? 'expense_splits' : 'expenses',
    action: h.action,
    oldData: asObject(h.old_data),
    newData: asObject(h.new_data),
  }));
}
