/**
 * Builds `ReportDocument`s from report RPC results (pure – no I/O, unit tested).
 * Inputs mirror `report_data`, `report_transactions`, `report_settlements`, the balance RPCs and
 * `list_budgets`, converted to camelCase by the `parse*` helpers.
 */
import { budgetStatus, PERIOD_LABELS, STATUS_LABELS, type BudgetPeriod } from '@/lib/domain/budgets';
import type { CurrencyFormat } from '@/lib/domain/money';
import { sumMinor } from '@/lib/domain/money';
import { SPLIT_METHOD_LABELS, type SplitMethod } from '@/lib/domain/splits';
import { formatDateTime, formatDay } from '@/lib/format/date';
import {
  BUCKET_LABELS,
  bucketLabel,
  bucketTitle,
  formatRange,
  REPORT_META,
  type Bucket,
  type ReportType,
} from '@/lib/reports/filters';
import {
  averageMinor,
  basisPoints,
  type ReportChart,
  type ReportColumn,
  type ReportDocument,
  type ReportFilterLabel,
  type ReportMetric,
  type ReportTable,
} from '@/lib/reports/model';

// ───────────────────────── inputs ─────────────────────────

export type ReportSummary = {
  totalMinor: number;
  count: number;
  maxMinor: number;
  myShareMinor: number;
  paidByMeMinor: number;
  workspaceCount: number;
};

export type CategoryTotalRow = {
  categoryId: string;
  workspaceId: string;
  name: string;
  color: string | null;
  icon: string | null;
  totalMinor: number;
  count: number;
  myShareMinor: number;
};

export type PersonTotalRow = {
  participantId: string;
  workspaceId: string;
  displayName: string;
  isGuest: boolean;
  isMe: boolean;
  paidMinor: number;
  paidCount: number;
  shareMinor: number;
  shareCount: number;
};

export type WorkspaceTotalRow = {
  workspaceId: string;
  name: string;
  currency: string;
  totalMinor: number;
  count: number;
  myShareMinor: number;
};

export type MethodTotalRow = {
  paymentMethodId: string | null;
  name: string;
  icon: string | null;
  totalMinor: number;
  count: number;
};

export type TrendRow = { bucketStart: string; totalMinor: number; count: number; myShareMinor: number };

export type ReportData = {
  summary: ReportSummary;
  byCategory: CategoryTotalRow[];
  byPerson: PersonTotalRow[];
  byWorkspace: WorkspaceTotalRow[];
  byMethod: MethodTotalRow[];
  trend: TrendRow[];
};

type Json = Record<string, unknown>;
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0));
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const list = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);

/** Converts the `report_data` JSON (snake_case, bigint as number) into `ReportData`. */
export function parseReportData(json: unknown): ReportData {
  const root = (json ?? {}) as Json;
  const s = (root.summary ?? {}) as Json;
  return {
    summary: {
      totalMinor: num(s.total_minor),
      count: num(s.count),
      maxMinor: num(s.max_minor),
      myShareMinor: num(s.my_share_minor),
      paidByMeMinor: num(s.paid_by_me_minor),
      workspaceCount: num(s.workspace_count),
    },
    byCategory: list(root.by_category).map((c) => ({
      categoryId: str(c.category_id),
      workspaceId: str(c.workspace_id),
      name: str(c.name),
      color: strOrNull(c.color),
      icon: strOrNull(c.icon),
      totalMinor: num(c.total_minor),
      count: num(c.count),
      myShareMinor: num(c.my_share_minor),
    })),
    byPerson: list(root.by_person).map((p) => ({
      participantId: str(p.participant_id),
      workspaceId: str(p.workspace_id),
      displayName: str(p.display_name),
      isGuest: p.is_guest === true,
      isMe: p.is_me === true,
      paidMinor: num(p.paid_minor),
      paidCount: num(p.paid_count),
      shareMinor: num(p.share_minor),
      shareCount: num(p.share_count),
    })),
    byWorkspace: list(root.by_workspace).map((w) => ({
      workspaceId: str(w.workspace_id),
      name: str(w.name),
      currency: str(w.default_currency),
      totalMinor: num(w.total_minor),
      count: num(w.count),
      myShareMinor: num(w.my_share_minor),
    })),
    byMethod: list(root.by_method).map((m) => ({
      paymentMethodId: strOrNull(m.payment_method_id),
      name: str(m.name),
      icon: strOrNull(m.icon),
      totalMinor: num(m.total_minor),
      count: num(m.count),
    })),
    trend: list(root.trend).map((t) => ({
      bucketStart: str(t.bucket_start).slice(0, 10),
      totalMinor: num(t.total_minor),
      count: num(t.count),
      myShareMinor: num(t.my_share_minor),
    })),
  };
}

export type TransactionRow = {
  id: string;
  workspaceId: string;
  workspaceName: string;
  title: string;
  expenseDate: string;
  amountMinor: number;
  categoryName: string;
  paidByName: string;
  paymentMethodName: string | null;
  splitMethod: SplitMethod;
  participantCount: number;
  myShareMinor: number;
};

export type SettlementRow = {
  id: string;
  workspaceId: string;
  workspaceName: string;
  settledOn: string;
  fromName: string;
  toName: string;
  amountMinor: number;
  paymentMethodName: string | null;
  notes: string | null;
  involvesMe: boolean;
};

export type BalancePerson = {
  participantId: string;
  displayName: string;
  isGuest: boolean;
  isMe: boolean;
  paidMinor: number;
  owedMinor: number;
  incomeReceivedMinor: number;
  incomeShareMinor: number;
  sentMinor: number;
  receivedMinor: number;
  netMinor: number;
};

export type BalanceDebt = { fromName: string; toName: string; amountMinor: number; involvesMe: boolean };

export type BalancesInput =
  | { kind: 'workspace'; people: BalancePerson[]; debts: BalanceDebt[] }
  | { kind: 'all'; workspaces: Array<{ workspaceId: string; name: string; netMinor: number }> };

export type BudgetRow = {
  id: string;
  name: string;
  scopeLabel: string;
  period: BudgetPeriod;
  isRecurring: boolean;
  periodStart: string;
  periodEnd: string;
  amountMinor: number;
  spentMinor: number;
  txCount: number;
  href: string;
};

// ───────────────────────── context ─────────────────────────

export type ReportContext = {
  type: ReportType;
  /** Workspace name or "All INR workspaces". */
  scopeLabel: string;
  /** Adds workspace columns when several workspaces are covered. */
  multiWorkspace: boolean;
  currency: CurrencyFormat;
  dateFormat: string;
  timeZone: string;
  generatedAt: string;
  from: string;
  to: string;
  today: string;
  bucket: Bucket;
  filters: ReportFilterLabel[];
  /** Base path for row links, e.g. `/w/<id>` (expenses) – optional. */
  expenseHref?: (row: { id: string; workspaceId: string }) => string;
};

function baseDocument(ctx: ReportContext, period: string): ReportDocument {
  return {
    type: ctx.type,
    title: `${REPORT_META[ctx.type].title} report`,
    subtitle: ctx.scopeLabel,
    period,
    generatedAt: ctx.generatedAt,
    timeZone: ctx.timeZone,
    dateFormat: ctx.dateFormat,
    currency: ctx.currency,
    filters: ctx.filters,
    metrics: [],
    charts: [],
    tables: [],
    notes: [],
  };
}

const rangeOf = (ctx: ReportContext) => formatRange({ from: ctx.from, to: ctx.to }, ctx.dateFormat);
const asOf = (ctx: ReportContext) => `As of ${formatDay(ctx.today, ctx.dateFormat)}`;

const money = (key: string, label: string, extra: Partial<ReportColumn> = {}): ReportColumn => ({
  key,
  label,
  type: 'money',
  total: true,
  ...extra,
});
const count = (key: string, label: string, extra: Partial<ReportColumn> = {}): ReportColumn => ({
  key,
  label,
  type: 'count',
  total: true,
  ...extra,
});
const text = (key: string, label: string, extra: Partial<ReportColumn> = {}): ReportColumn => ({
  key,
  label,
  type: 'text',
  ...extra,
});
const percent = (key: string, label: string): ReportColumn => ({ key, label, type: 'percent' });

function workspaceNames(data: ReportData): Map<string, string> {
  return new Map(data.byWorkspace.map((w) => [w.workspaceId, w.name]));
}

function trendChart(ctx: ReportContext, data: ReportData): ReportChart {
  return {
    kind: 'columns',
    id: 'trend',
    title: `Spending by ${BUCKET_LABELS[ctx.bucket].toLowerCase()}`,
    points: data.trend.map((t) => ({
      key: t.bucketStart,
      label: bucketLabel(t.bucketStart, ctx.bucket),
      valueMinor: t.totalMinor,
    })),
  };
}

function categoryChart(data: ReportData, limit?: number): ReportChart {
  const items = data.byCategory.filter((c) => c.totalMinor > 0);
  return {
    kind: 'bars',
    id: 'categories',
    title: limit ? 'Top categories' : 'Spending by category',
    items: (limit ? items.slice(0, limit) : items).map((c) => ({
      key: `${c.workspaceId}:${c.categoryId}`,
      label: c.name,
      valueMinor: c.totalMinor,
      color: c.color,
    })),
    total: data.summary.totalMinor,
  };
}

function categoryTable(ctx: ReportContext, data: ReportData, detailed: boolean): ReportTable {
  const names = workspaceNames(data);
  const columns: ReportColumn[] = [text('name', 'Category')];
  if (ctx.multiWorkspace) columns.push(text('workspace', 'Workspace'));
  columns.push(count('count', 'Expenses'), money('total', 'Total'), percent('share', '% of total'));
  if (detailed) columns.push(money('average', 'Average', { total: false }), money('mine', 'Your share'));
  return {
    id: 'categories',
    title: 'Spending by category',
    columns,
    rows: data.byCategory.map((c) => ({
      cells: {
        name: c.name,
        workspace: names.get(c.workspaceId) ?? '',
        count: c.count,
        total: c.totalMinor,
        share: basisPoints(c.totalMinor, data.summary.totalMinor),
        average: averageMinor(c.totalMinor, c.count),
        mine: c.myShareMinor,
      },
    })),
    totals: true,
    emptyMessage: 'No expenses in this period.',
  };
}

function trendTable(ctx: ReportContext, data: ReportData, cumulative: boolean): ReportTable {
  const columns: ReportColumn[] = [
    text('period', BUCKET_LABELS[ctx.bucket]),
    count('count', 'Expenses'),
    money('total', 'Total'),
    money('mine', 'Your share'),
  ];
  if (cumulative) columns.push(money('running', 'Running total', { total: false }));
  let running = 0;
  return {
    id: 'trend',
    title: 'Spending over time',
    columns,
    rows: data.trend.map((t) => {
      running = sumMinor([running, t.totalMinor]);
      return {
        cells: {
          period: bucketTitle(t.bucketStart, ctx.bucket, ctx.dateFormat),
          count: t.count,
          total: t.totalMinor,
          mine: t.myShareMinor,
          running,
        },
      };
    }),
    totals: true,
    emptyMessage: 'No expenses in this period.',
  };
}

function spendingMetrics(data: ReportData): ReportMetric[] {
  const s = data.summary;
  return [
    { label: 'Total spent', value: s.totalMinor, type: 'money' },
    { label: 'Expenses', value: s.count, type: 'count' },
    { label: 'Average expense', value: averageMinor(s.totalMinor, s.count), type: 'money' },
    { label: 'Largest expense', value: s.maxMinor, type: 'money' },
    { label: 'Your share', value: s.myShareMinor, type: 'money' },
    { label: 'You paid', value: s.paidByMeMinor, type: 'money' },
  ];
}

// ───────────────────────── builders ─────────────────────────

export function buildOverviewReport(ctx: ReportContext, data: ReportData): ReportDocument {
  const doc = baseDocument(ctx, rangeOf(ctx));
  doc.metrics = spendingMetrics(data);
  doc.charts = [trendChart(ctx, data), categoryChart(data, 8)];
  doc.tables = [categoryTable(ctx, data, false), trendTable(ctx, data, false)];
  return doc;
}

export function buildCategoriesReport(ctx: ReportContext, data: ReportData): ReportDocument {
  const doc = baseDocument(ctx, rangeOf(ctx));
  const used = data.byCategory.filter((c) => c.count > 0);
  const top = used[0];
  doc.metrics = [
    { label: 'Total spent', value: data.summary.totalMinor, type: 'money' },
    { label: 'Categories used', value: used.length, type: 'count' },
    {
      label: 'Top category',
      value: top ? top.name : null,
      type: 'text',
      hint: top ? `${basisPointsLabel(top.totalMinor, data.summary.totalMinor)} of spending` : undefined,
    },
    { label: 'Your share', value: data.summary.myShareMinor, type: 'money' },
  ];
  doc.charts = [categoryChart(data)];
  doc.tables = [categoryTable(ctx, data, true)];
  return doc;
}

function basisPointsLabel(part: number, whole: number): string {
  const bp = basisPoints(part, whole);
  return bp === null ? '0%' : `${Math.round(bp / 100)}%`;
}

export function buildPeopleReport(ctx: ReportContext, data: ReportData): ReportDocument {
  const doc = baseDocument(ctx, rangeOf(ctx));
  const names = workspaceNames(data);
  const involved = data.byPerson.filter((p) => p.paidCount > 0 || p.shareCount > 0);
  doc.metrics = [
    { label: 'Total spent', value: data.summary.totalMinor, type: 'money' },
    { label: 'People involved', value: involved.length, type: 'count' },
    { label: 'You paid', value: data.summary.paidByMeMinor, type: 'money' },
    { label: 'Your share', value: data.summary.myShareMinor, type: 'money' },
  ];
  doc.charts = [
    {
      kind: 'bars',
      id: 'shares',
      title: 'Share of spending',
      items: [...involved]
        .sort((a, b) => b.shareMinor - a.shareMinor)
        .map((p) => ({
          key: p.participantId,
          label: p.isMe ? `${p.displayName} (you)` : p.displayName,
          valueMinor: p.shareMinor,
          color: null,
        })),
      total: data.summary.totalMinor,
    },
  ];
  const columns: ReportColumn[] = [text('name', 'Person')];
  if (ctx.multiWorkspace) columns.push(text('workspace', 'Workspace'));
  columns.push(
    text('kind', 'Type', { width: 1 }),
    money('paid', 'Paid'),
    count('paidCount', 'Expenses paid'),
    money('share', 'Share'),
    count('shareCount', 'Expenses shared'),
    money('net', 'Paid − share', { signed: true }),
    percent('pct', '% of spending'),
  );
  doc.tables = [
    {
      id: 'people',
      title: 'Paid and owed per person',
      columns,
      rows: involved.map((p) => ({
        cells: {
          name: p.isMe ? `${p.displayName} (you)` : p.displayName,
          workspace: names.get(p.workspaceId) ?? '',
          kind: p.isGuest ? 'Guest' : 'Member',
          paid: p.paidMinor,
          paidCount: p.paidCount,
          share: p.shareMinor,
          shareCount: p.shareCount,
          net: p.paidMinor - p.shareMinor,
          pct: basisPoints(p.shareMinor, data.summary.totalMinor),
        },
      })),
      totals: true,
      emptyMessage: 'No expenses in this period.',
    },
  ];
  doc.notes = ['“Paid − share” covers expenses in this period only. Settlements are in the Balances report.'];
  return doc;
}

export function buildTrendReport(ctx: ReportContext, data: ReportData): ReportDocument {
  const doc = baseDocument(ctx, rangeOf(ctx));
  const unit = BUCKET_LABELS[ctx.bucket].toLowerCase();
  const busiest = data.trend.reduce<TrendRow | null>(
    (best, t) => (t.totalMinor > 0 && (!best || t.totalMinor > best.totalMinor) ? t : best),
    null,
  );
  doc.metrics = [
    { label: 'Total spent', value: data.summary.totalMinor, type: 'money' },
    {
      label: `Average per ${unit}`,
      value: averageMinor(data.summary.totalMinor, data.trend.length),
      type: 'money',
    },
    {
      label: `Busiest ${unit}`,
      value: busiest ? bucketTitle(busiest.bucketStart, ctx.bucket, ctx.dateFormat) : null,
      type: 'text',
    },
    { label: 'Expenses', value: data.summary.count, type: 'count' },
  ];
  doc.charts = [trendChart(ctx, data)];
  doc.tables = [trendTable(ctx, data, true)];
  return doc;
}

export function buildWorkspacesReport(ctx: ReportContext, data: ReportData): ReportDocument {
  const doc = baseDocument(ctx, rangeOf(ctx));
  doc.metrics = [
    { label: 'Total spent', value: data.summary.totalMinor, type: 'money' },
    { label: 'Workspaces', value: data.byWorkspace.length, type: 'count' },
    { label: 'Expenses', value: data.summary.count, type: 'count' },
    { label: 'Your share', value: data.summary.myShareMinor, type: 'money' },
  ];
  doc.charts = [
    {
      kind: 'bars',
      id: 'workspaces',
      title: 'Spending by workspace',
      items: data.byWorkspace
        .filter((w) => w.totalMinor > 0)
        .map((w) => ({ key: w.workspaceId, label: w.name, valueMinor: w.totalMinor, color: null })),
      total: data.summary.totalMinor,
    },
  ];
  doc.tables = [
    {
      id: 'workspaces',
      title: 'Spending by workspace',
      columns: [
        text('name', 'Workspace'),
        count('count', 'Expenses'),
        money('total', 'Total'),
        percent('share', '% of total'),
        money('mine', 'Your share'),
      ],
      rows: data.byWorkspace.map((w) => ({
        cells: {
          name: w.name,
          count: w.count,
          total: w.totalMinor,
          share: basisPoints(w.totalMinor, data.summary.totalMinor),
          mine: w.myShareMinor,
        },
      })),
      totals: true,
      emptyMessage: 'No workspaces to report on.',
    },
  ];
  return doc;
}

export function buildPaymentMethodsReport(ctx: ReportContext, data: ReportData): ReportDocument {
  const doc = baseDocument(ctx, rangeOf(ctx));
  const top = data.byMethod[0];
  doc.metrics = [
    { label: 'Total spent', value: data.summary.totalMinor, type: 'money' },
    { label: 'Methods used', value: data.byMethod.length, type: 'count' },
    { label: 'Most used', value: top ? top.name : null, type: 'text' },
    { label: 'Expenses', value: data.summary.count, type: 'count' },
  ];
  doc.charts = [
    {
      kind: 'bars',
      id: 'methods',
      title: 'Spending by payment method',
      items: data.byMethod.map((m) => ({
        key: m.paymentMethodId ?? 'none',
        label: m.name,
        valueMinor: m.totalMinor,
        color: null,
      })),
      total: data.summary.totalMinor,
    },
  ];
  doc.tables = [
    {
      id: 'methods',
      title: 'Spending by payment method',
      columns: [
        text('name', 'Payment method'),
        count('count', 'Expenses'),
        money('total', 'Total'),
        percent('share', '% of total'),
        money('average', 'Average', { total: false }),
      ],
      rows: data.byMethod.map((m) => ({
        cells: {
          name: m.name,
          count: m.count,
          total: m.totalMinor,
          share: basisPoints(m.totalMinor, data.summary.totalMinor),
          average: averageMinor(m.totalMinor, m.count),
        },
      })),
      totals: true,
      emptyMessage: 'No expenses in this period.',
    },
  ];
  return doc;
}

export function buildBalancesReport(ctx: ReportContext, input: BalancesInput): ReportDocument {
  const doc = baseDocument(ctx, asOf(ctx));
  doc.notes = ['Balances include every expense and settlement to date; date filters do not apply.'];

  if (input.kind === 'all') {
    const owed = sumMinor(input.workspaces.filter((w) => w.netMinor > 0).map((w) => w.netMinor));
    const owe = sumMinor(input.workspaces.filter((w) => w.netMinor < 0).map((w) => -w.netMinor));
    doc.metrics = [
      { label: 'You are owed', value: owed, type: 'money' },
      { label: 'You owe', value: owe, type: 'money' },
      { label: 'Net balance', value: owed - owe, type: 'money', signed: true },
      { label: 'Workspaces', value: input.workspaces.length, type: 'count' },
    ];
    doc.tables = [
      {
        id: 'balances',
        title: 'Your balance per workspace',
        columns: [text('name', 'Workspace'), money('net', 'Your balance', { signed: true })],
        rows: input.workspaces.map((w) => ({
          cells: { name: w.name, net: w.netMinor },
          href: `/w/${w.workspaceId}/settlements`,
        })),
        totals: true,
        emptyMessage: 'No active workspaces in this currency.',
      },
    ];
    doc.notes.push('Positive: you are owed money. Negative: you owe money.');
    return doc;
  }

  const me = input.people.find((p) => p.isMe);
  const outstanding = sumMinor(input.debts.map((d) => d.amountMinor));
  doc.metrics = [
    { label: 'Your balance', value: me ? me.netMinor : null, type: 'money', signed: true },
    { label: 'Outstanding', value: outstanding, type: 'money', hint: 'Total still to be settled' },
    { label: 'Payments needed', value: input.debts.length, type: 'count' },
    {
      label: 'Settled up',
      value: input.people.filter((p) => p.netMinor === 0).length,
      type: 'count',
      hint: 'People with a zero balance',
    },
  ];
  const hasIncome = input.people.some((p) => p.incomeReceivedMinor !== 0 || p.incomeShareMinor !== 0);
  doc.tables = [
    {
      id: 'balances',
      title: 'Balance per person',
      columns: [
        text('name', 'Person'),
        text('kind', 'Type', { width: 1 }),
        money('paid', 'Paid'),
        money('owed', 'Share'),
        ...(hasIncome ? [money('incomeReceived', 'Income received'), money('incomeShare', 'Income share')] : []),
        money('sent', 'Settlements sent'),
        money('received', 'Settlements received'),
        money('net', 'Balance', { signed: true }),
      ],
      rows: input.people.map((p) => ({
        cells: {
          name: p.isMe ? `${p.displayName} (you)` : p.displayName,
          kind: p.isGuest ? 'Guest' : 'Member',
          paid: p.paidMinor,
          owed: p.owedMinor,
          ...(hasIncome && { incomeReceived: p.incomeReceivedMinor, incomeShare: p.incomeShareMinor }),
          sent: p.sentMinor,
          received: p.receivedMinor,
          net: p.netMinor,
        },
      })),
      totals: true,
      emptyMessage: 'Nobody in this workspace yet.',
    },
    {
      id: 'debts',
      title: 'Who owes whom',
      columns: [text('from', 'From'), text('to', 'To'), money('amount', 'Amount')],
      rows: input.debts.map((d) => ({ cells: { from: d.fromName, to: d.toName, amount: d.amountMinor } })),
      totals: true,
      emptyMessage: 'Everyone is settled up.',
    },
  ];
  doc.notes.push(
    hasIncome
      ? 'Balance = paid − share − income received + income share + settlements sent − settlements received. Positive: is owed money.'
      : 'Balance = paid + settlements sent − share − settlements received. Positive: is owed money.',
  );
  return doc;
}

export function buildSettlementsReport(
  ctx: ReportContext,
  input: { rows: SettlementRow[]; totalCount: number; totalMinor: number; complete: boolean },
): ReportDocument {
  const doc = baseDocument(ctx, rangeOf(ctx));
  doc.metrics = [
    { label: 'Total settled', value: input.totalMinor, type: 'money' },
    { label: 'Settlements', value: input.totalCount, type: 'count' },
    {
      label: 'Average payment',
      value: averageMinor(input.totalMinor, input.totalCount),
      type: 'money',
    },
  ];
  const columns: ReportColumn[] = [
    { key: 'date', label: 'Date', type: 'date' },
    text('from', 'From'),
    text('to', 'To'),
  ];
  if (ctx.multiWorkspace) columns.push(text('workspace', 'Workspace'));
  columns.push(text('method', 'Method', { width: 1 }), money('amount', 'Amount'), text('notes', 'Notes'));
  doc.tables = [
    {
      id: 'settlements',
      title: 'Settlements',
      columns,
      rows: input.rows.map((s) => ({
        cells: {
          date: s.settledOn,
          from: s.fromName,
          to: s.toName,
          workspace: s.workspaceName,
          method: s.paymentMethodName,
          amount: s.amountMinor,
          notes: s.notes,
        },
      })),
      totals: input.complete,
      emptyMessage: 'No settlements in this period.',
    },
  ];
  doc.notes = ['Voided settlements are not included.'];
  return doc;
}

export function buildBudgetsReport(ctx: ReportContext, budgets: BudgetRow[]): ReportDocument {
  const doc = baseDocument(ctx, asOf(ctx));
  const statuses = budgets.map((b) => budgetStatus(b.spentMinor, b.amountMinor));
  doc.metrics = [
    { label: 'Active budgets', value: budgets.length, type: 'count' },
    { label: 'Over budget', value: statuses.filter((s) => s === 'exceeded').length, type: 'count' },
    {
      label: 'Almost used',
      value: statuses.filter((s) => s === 'warning' || s === 'reached').length,
      type: 'count',
      hint: '90% or more used',
    },
    {
      label: 'On track',
      value: statuses.filter((s) => s === 'on_track' || s === 'notice' || s === 'caution').length,
      type: 'count',
    },
  ];
  doc.tables = [
    {
      id: 'budgets',
      title: 'Current budget periods',
      columns: [
        text('name', 'Budget'),
        text('scope', 'Applies to'),
        text('period', 'Period', { width: 1 }),
        { key: 'start', label: 'From', type: 'date' },
        { key: 'end', label: 'To', type: 'date' },
        money('limit', 'Limit', { total: false }),
        money('spent', 'Spent', { total: false }),
        money('remaining', 'Remaining', { total: false, signed: true }),
        percent('used', 'Used'),
        text('status', 'Status', { width: 1 }),
      ],
      rows: budgets.map((b, i) => ({
        cells: {
          name: b.name,
          scope: b.scopeLabel,
          period: `${PERIOD_LABELS[b.period]}${b.isRecurring || b.period === 'custom' ? '' : ' (once)'}`,
          start: b.periodStart,
          end: b.periodEnd,
          limit: b.amountMinor,
          spent: b.spentMinor,
          remaining: b.amountMinor - b.spentMinor,
          used: basisPoints(b.spentMinor, b.amountMinor),
          status: STATUS_LABELS[statuses[i]!],
        },
        href: b.href,
      })),
      // Budgets can overlap (a category budget inside a workspace budget), so their sums mean nothing.
      totals: false,
      emptyMessage: 'No active budgets.',
    },
  ];
  doc.notes = ['Each budget shows the period that contains today. Archived budgets are not included.'];
  return doc;
}

export function buildTransactionsReport(
  ctx: ReportContext,
  input: { summary: ReportSummary; rows: TransactionRow[]; complete: boolean; truncatedAt?: number },
): ReportDocument {
  const doc = baseDocument(ctx, rangeOf(ctx));
  doc.metrics = [
    { label: 'Expenses', value: input.summary.count, type: 'count' },
    { label: 'Total spent', value: input.summary.totalMinor, type: 'money' },
    { label: 'Your share', value: input.summary.myShareMinor, type: 'money' },
    { label: 'You paid', value: input.summary.paidByMeMinor, type: 'money' },
  ];
  const columns: ReportColumn[] = [{ key: 'date', label: 'Date', type: 'date' }, text('title', 'Expense')];
  if (ctx.multiWorkspace) columns.push(text('workspace', 'Workspace'));
  columns.push(
    text('category', 'Category'),
    text('paidBy', 'Paid by'),
    text('method', 'Method', { width: 1 }),
    text('split', 'Split', { width: 1 }),
    money('amount', 'Amount'),
    money('mine', 'Your share'),
  );
  doc.tables = [
    {
      id: 'transactions',
      title: 'Transactions',
      columns,
      rows: input.rows.map((t) => ({
        cells: {
          date: t.expenseDate,
          title: t.title,
          workspace: t.workspaceName,
          category: t.categoryName,
          paidBy: t.paidByName,
          method: t.paymentMethodName,
          split: `${SPLIT_METHOD_LABELS[t.splitMethod]}, ${t.participantCount} ${t.participantCount === 1 ? 'person' : 'people'}`,
          amount: t.amountMinor,
          mine: t.myShareMinor,
        },
        href: ctx.expenseHref?.(t),
      })),
      totals: input.complete,
      emptyMessage: 'No expenses in this period.',
    },
  ];
  if (input.truncatedAt !== undefined) {
    doc.notes.push(
      `Only the newest ${input.truncatedAt.toLocaleString('en-US')} expenses are listed; the figures above cover all of them. Narrow the date range to export the rest.`,
    );
  }
  return doc;
}

/** "Generated 6 Dec 2026, 14:05 (Asia/Kolkata)". */
export function generatedLabel(doc: Pick<ReportDocument, 'generatedAt' | 'dateFormat' | 'timeZone'>): string {
  return `Generated ${formatDateTime(doc.generatedAt, doc.dateFormat, doc.timeZone)} (${doc.timeZone})`;
}
