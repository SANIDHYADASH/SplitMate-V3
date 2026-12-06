import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireUserId } from '@/lib/auth/session';
import type { CurrencyFormat } from '@/lib/domain/money';
import { todayIn } from '@/lib/format/date';
import { hasPermission, type WorkspaceSettings } from '@/lib/permissions';
import {
  buildBalancesReport,
  buildBudgetsReport,
  buildCategoriesReport,
  buildOverviewReport,
  buildPaymentMethodsReport,
  buildPeopleReport,
  buildSettlementsReport,
  buildTransactionsReport,
  buildTrendReport,
  buildWorkspacesReport,
  parseReportData,
  type BudgetRow,
  type ReportContext,
  type ReportData,
  type SettlementRow,
  type TransactionRow,
} from '@/lib/reports/build';
import { BUCKET_LABELS, type ReportFilters } from '@/lib/reports/filters';
import type { ReportDocument, ReportFilterLabel } from '@/lib/reports/model';
import type { MyReportWorkspace, ReportScope } from '@/lib/reports/scope';
import { listBudgets } from '@/server/queries/budgets';
import { getMyPreferences, type UserPreferences } from '@/server/queries/expenses';
import {
  getMyWorkspaceBalances,
  getPairwiseBalances,
  getWorkspaceBalances,
} from '@/server/queries/settlements';
import {
  listCategories,
  listCurrencies,
  listMyWorkspaces,
  listParticipants,
  listPaymentMethods,
  throwQueryError,
} from '@/server/queries/workspaces';

/** Rows per page on the web for the ledger-style reports. */
export const REPORT_PAGE_SIZE = 50;
/** Rows per RPC call when exporting (the RPC maximum). */
const EXPORT_BATCH = 1000;
/** Ledger rows per export (totals still cover everything); PDF layout costs far more per row. */
export const EXPORT_ROW_LIMITS = { xlsx: 10_000, pdf: 2_000 } as const;

/**
 * The caller's workspaces, flagged with whether they may view reports there (mirrors
 * `private.has_permission(…, 'view_reports')`, which the RPCs enforce again). Settings are read under RLS in
 * parallel with the workspace list, so this costs one round trip.
 */
export const listReportWorkspaces = cache(async (): Promise<MyReportWorkspace[]> => {
  const supabase = await createClient();
  const [workspaces, { data, error }] = await Promise.all([
    listMyWorkspaces(),
    supabase.from('workspace_settings').select('workspace_id, members_can_view_reports'),
  ]);
  if (error) throwQueryError('workspace settings', error);
  const settings = new Map(data.map((s) => [s.workspace_id, s]));
  return workspaces
    .map((w) => ({
      id: w.id,
      name: w.name,
      currency: w.defaultCurrency,
      archived: w.archivedAt !== null,
      canReport: hasPermission(
        w.role,
        (settings.get(w.id) ?? null) as WorkspaceSettings | null,
        w.archivedAt !== null,
        'view_reports',
      ),
    }))
    .sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
});

const scopeIds = (scope: ReportScope) =>
  scope.kind === 'workspace' ? [scope.workspace.id] : scope.workspaces.map((w) => w.id);

async function currencyFormat(code: string): Promise<CurrencyFormat> {
  const currencies = await listCurrencies();
  return { code, locale: currencies.find((c) => c.code === code)?.locale ?? 'en-IN' };
}

async function fetchReportData(scope: ReportScope, f: ReportFilters): Promise<ReportData> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('report_data', {
    p_workspace_ids: scopeIds(scope),
    p_from: f.from,
    p_to: f.to,
    p_category_id: f.category ?? undefined,
    p_participant_id: f.person ?? undefined,
    p_payment_method_id: f.method ?? undefined,
    p_bucket: f.bucket,
  });
  if (error) throwQueryError('report', error);
  return parseReportData(data);
}

type Page = { limit: number; offset: number };

async function fetchTransactions(scope: ReportScope, f: ReportFilters, page: Page) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('report_transactions', {
    p_workspace_ids: scopeIds(scope),
    p_from: f.from,
    p_to: f.to,
    p_category_id: f.category ?? undefined,
    p_participant_id: f.person ?? undefined,
    p_payment_method_id: f.method ?? undefined,
    p_limit: page.limit,
    p_offset: page.offset,
  });
  if (error) throwQueryError('transactions', error);
  const rows: TransactionRow[] = data.map((t) => ({
    id: t.id,
    workspaceId: t.workspace_id,
    workspaceName: t.workspace_name,
    title: t.title,
    expenseDate: t.expense_date,
    amountMinor: t.amount_minor,
    categoryName: t.category_name,
    paidByName: t.paid_by_name,
    paymentMethodName: (t.payment_method_name as string | null) ?? null,
    splitMethod: t.split_method,
    participantCount: t.participant_count,
    myShareMinor: t.my_share_minor,
  }));
  return { rows, totalCount: data[0]?.total_count ?? 0 };
}

async function fetchSettlements(scope: ReportScope, f: ReportFilters, page: Page) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('report_settlements', {
    p_workspace_ids: scopeIds(scope),
    p_from: f.from,
    p_to: f.to,
    p_participant_id: f.person ?? undefined,
    p_payment_method_id: f.method ?? undefined,
    p_limit: page.limit,
    p_offset: page.offset,
  });
  if (error) throwQueryError('settlements', error);
  const rows: SettlementRow[] = data.map((s) => ({
    id: s.id,
    workspaceId: s.workspace_id,
    workspaceName: s.workspace_name,
    settledOn: s.settled_on,
    fromName: s.from_name,
    toName: s.to_name,
    amountMinor: s.amount_minor,
    paymentMethodName: (s.payment_method_name as string | null) ?? null,
    notes: (s.notes as string | null) ?? null,
    involvesMe: s.involves_me,
  }));
  const first = data[0];
  return {
    rows,
    totalCount: first?.total_count ?? 0,
    // numeric comes back as a string from PostgREST.
    totalMinor: first ? Number(first.total_minor) : 0,
  };
}

/**
 * Web: one page (a page past the end returns no rows but still the overall counts).
 * Export: consecutive batches up to the format's row limit.
 */
async function collect<T, B extends { rows: T[]; totalCount: number }>(
  mode: ReportMode,
  pageNumber: number,
  fetch: (page: Page) => Promise<B>,
): Promise<B> {
  if (mode === 'web') {
    const offset = (pageNumber - 1) * REPORT_PAGE_SIZE;
    const result = await fetch({ limit: REPORT_PAGE_SIZE, offset });
    if (result.rows.length > 0 || offset === 0) return result;
    return { ...(await fetch({ limit: 1, offset: 0 })), rows: [] };
  }
  const limit = EXPORT_ROW_LIMITS[mode];
  const first = await fetch({ limit: Math.min(EXPORT_BATCH, limit), offset: 0 });
  const rows = [...first.rows];
  while (rows.length < Math.min(first.totalCount, limit)) {
    const batch = await fetch({ limit: Math.min(EXPORT_BATCH, limit - rows.length), offset: rows.length });
    if (batch.rows.length === 0) break;
    rows.push(...batch.rows);
  }
  return { ...first, rows: rows.slice(0, limit) };
}

async function filterLabels(scope: ReportScope, f: ReportFilters): Promise<ReportFilterLabel[]> {
  const labels: ReportFilterLabel[] = [];
  if (scope.kind === 'all') {
    labels.push({ label: 'Currency', value: scope.currency });
    labels.push({ label: 'Workspaces', value: scope.workspaces.map((w) => w.name).join(', ') });
  }
  if (f.category && scope.kind === 'workspace') {
    const categories = await listCategories(scope.workspace.id);
    labels.push({ label: 'Category', value: categories.find((c) => c.id === f.category)?.name ?? 'Unknown' });
  }
  if (f.person && scope.kind === 'workspace') {
    const people = await listParticipants(scope.workspace.id);
    labels.push({ label: 'Person', value: people.find((p) => p.id === f.person)?.displayName ?? 'Unknown' });
  }
  if (f.method) {
    const methods = await listReportPaymentMethods(scope);
    labels.push({
      label: 'Payment method',
      value: methods.find((m) => m.id === f.method)?.name ?? 'Unknown',
    });
  }
  if (f.type === 'overview' || f.type === 'trend') {
    labels.push({ label: 'Grouped by', value: BUCKET_LABELS[f.bucket] });
  }
  return labels;
}

/** Payment methods selectable as a filter: the workspace's own plus system ones; system only across workspaces. */
export async function listReportPaymentMethods(
  scope: ReportScope,
): Promise<Array<{ id: string; name: string }>> {
  if (scope.kind === 'workspace') {
    const methods = await listPaymentMethods(scope.workspace.id);
    return methods.map((m) => ({ id: m.id, name: m.name }));
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('payment_methods')
    .select('id, name')
    .is('workspace_id', null)
    .order('sort_order');
  if (error) throwQueryError('payment methods', error);
  return data;
}

export type ReportMode = 'web' | 'pdf' | 'xlsx';

export type LoadedReport = {
  document: ReportDocument;
  /** Ledger reports on the web: rows across all pages (for pagination). */
  totalRows: number | null;
};

/** Fetches the data for one report and builds its document. */
export async function loadReport(
  scope: ReportScope,
  f: ReportFilters,
  mode: ReportMode,
  prefs?: UserPreferences,
): Promise<LoadedReport> {
  const preferences = prefs ?? (await getMyPreferences());
  const currencyCode = scope.kind === 'workspace' ? scope.workspace.currency : scope.currency;
  const today = todayIn(preferences.timeZone);
  // The report data does not depend on labels or currency formatting, so all three load together.
  const [currency, filters, build] = await Promise.all([
    currencyFormat(currencyCode),
    filterLabels(scope, f),
    fetchReport(scope, f, mode, today),
  ]);
  return build({
    type: f.type,
    scopeLabel:
      scope.kind === 'workspace'
        ? scope.workspace.name
        : `All ${scope.currency} workspaces (${scope.workspaces.length})`,
    multiWorkspace: scope.kind === 'all' && scope.workspaces.length > 1,
    currency,
    dateFormat: preferences.dateFormat,
    timeZone: preferences.timeZone,
    generatedAt: new Date().toISOString(),
    from: f.from,
    to: f.to,
    today,
    bucket: f.bucket,
    filters,
    expenseHref: (row) => `/w/${row.workspaceId}/expenses/${row.id}`,
  });
}

type Builder = (ctx: ReportContext) => LoadedReport;

async function fetchReport(
  scope: ReportScope,
  f: ReportFilters,
  mode: ReportMode,
  today: string,
): Promise<Builder> {
  const aggregate = async (build: (ctx: ReportContext, data: ReportData) => ReportDocument) => {
    const data = await fetchReportData(scope, f);
    return (ctx: ReportContext) => ({ document: build(ctx, data), totalRows: null });
  };

  switch (f.type) {
    case 'overview':
      return aggregate(buildOverviewReport);
    case 'categories':
      return aggregate(buildCategoriesReport);
    case 'people':
      return aggregate(buildPeopleReport);
    case 'trend':
      return aggregate(buildTrendReport);
    case 'workspaces':
      return aggregate(buildWorkspacesReport);
    case 'payment-methods':
      return aggregate(buildPaymentMethodsReport);
    case 'balances': {
      const balances = await loadBalances(scope);
      return (ctx) => ({ document: buildBalancesReport(ctx, balances), totalRows: null });
    }
    case 'budgets': {
      const rows = await loadBudgetRows(scope, today);
      return (ctx) => ({ document: buildBudgetsReport(ctx, rows), totalRows: null });
    }
    case 'settlements': {
      const result = await collect(mode, f.page, (page) => fetchSettlements(scope, f, page));
      return (ctx) => ({
        document: buildSettlementsReport(ctx, {
          rows: result.rows,
          totalCount: result.totalCount,
          totalMinor: result.totalMinor,
          complete: result.rows.length === result.totalCount,
        }),
        totalRows: result.totalCount,
      });
    }
    case 'transactions': {
      const [data, result] = await Promise.all([
        fetchReportData(scope, f),
        collect(mode, f.page, (page) => fetchTransactions(scope, f, page)),
      ]);
      const truncated = mode !== 'web' && result.totalCount > result.rows.length;
      return (ctx) => ({
        document: buildTransactionsReport(ctx, {
          summary: data.summary,
          rows: result.rows,
          complete: result.rows.length === result.totalCount,
          truncatedAt: truncated ? result.rows.length : undefined,
        }),
        totalRows: result.totalCount,
      });
    }
  }
}

async function loadBalances(scope: ReportScope) {
  if (scope.kind === 'all') {
    const balances = await getMyWorkspaceBalances();
    return {
      kind: 'all' as const,
      workspaces: scope.workspaces
        .filter((w) => balances.has(w.id))
        .map((w) => ({ workspaceId: w.id, name: w.name, netMinor: balances.get(w.id)! })),
    };
  }
  const id = scope.workspace.id;
  const [balances, debts, participants, userId] = await Promise.all([
    getWorkspaceBalances(id),
    getPairwiseBalances(id),
    listParticipants(id),
    requireUserId(),
  ]);
  const byId = new Map(participants.map((p) => [p.id, p]));
  const name = (pid: string) => byId.get(pid)?.displayName ?? 'Unknown';
  const me = participants.find((p) => p.userId === userId)?.id ?? null;
  return {
    kind: 'workspace' as const,
    people: balances
      .map((b) => ({
        ...b,
        displayName: name(b.participantId),
        isGuest: byId.get(b.participantId)?.isGuest ?? false,
        isMe: b.participantId === me,
      }))
      .sort((a, b) => b.netMinor - a.netMinor || a.displayName.localeCompare(b.displayName)),
    debts: debts.map((d) => ({
      fromName: name(d.fromParticipantId),
      toName: name(d.toParticipantId),
      amountMinor: d.amountMinor,
      involvesMe: d.fromParticipantId === me || d.toParticipantId === me,
    })),
  };
}

async function loadBudgetRows(scope: ReportScope, today: string): Promise<BudgetRow[]> {
  const [budgets, prefs] = await Promise.all([
    listBudgets({ asOf: today, workspaceId: scope.kind === 'workspace' ? scope.workspace.id : undefined }),
    getMyPreferences(),
  ]);
  const workspaces = new Map(
    (scope.kind === 'workspace' ? [scope.workspace] : scope.workspaces).map((w) => [w.id, w]),
  );
  const currency = scope.kind === 'workspace' ? scope.workspace.currency : scope.currency;
  return budgets
    .filter((b) =>
      b.workspaceId ? workspaces.has(b.workspaceId) : scope.kind === 'all' && prefs.currency === currency,
    )
    .map((b) => {
      const ws = b.workspaceId ? workspaces.get(b.workspaceId) : undefined;
      const scopeLabel =
        b.scope === 'personal'
          ? ws
            ? `Personal · ${ws.name}`
            : 'Personal (all workspaces)'
          : (ws?.name ?? '');
      return {
        id: b.id,
        name: b.name,
        scopeLabel,
        period: b.period,
        isRecurring: b.isRecurring,
        periodStart: b.periodStart,
        periodEnd: b.periodEnd,
        amountMinor: b.amountMinor,
        spentMinor: b.spentMinor,
        txCount: b.txCount,
        href:
          b.scope === 'workspace' && b.workspaceId
            ? `/w/${b.workspaceId}/budgets/${b.id}`
            : `/budgets/${b.id}`,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
