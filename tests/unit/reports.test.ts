import { describe, expect, it } from 'vitest';
import {
  buildBalancesReport,
  buildBudgetsReport,
  buildCategoriesReport,
  buildOverviewReport,
  buildPeopleReport,
  buildTransactionsReport,
  buildTrendReport,
  parseReportData,
  type ReportContext,
  type ReportData,
} from '@/lib/reports/build';
import {
  autoBucket,
  bucketCount,
  isValidRange,
  parseReportFilters,
  presetRange,
  reportFiltersToParams,
  reportTypesFor,
  weekStart,
} from '@/lib/reports/filters';
import { averageMinor, basisPoints, formatBasisPoints, formatCell, tableTotals } from '@/lib/reports/model';
import { resolveReportScope, type MyReportWorkspace } from '@/lib/reports/scope';

const WS = '11111111-1111-4111-8111-111111111111';
const CAT = '22222222-2222-4222-8222-222222222222';

describe('basisPoints / averageMinor', () => {
  it('rounds half up with integer maths', () => {
    expect(basisPoints(1, 3)).toBe(3333);
    expect(basisPoints(2, 3)).toBe(6667);
    expect(basisPoints(1, 8)).toBe(1250);
    expect(basisPoints(5, 5)).toBe(10000);
    expect(basisPoints(-1, 3)).toBe(-3333);
    expect(basisPoints(1, 0)).toBeNull();
  });

  it('handles amounts beyond float precision', () => {
    expect(basisPoints(999_999_999_999, 999_999_999_999)).toBe(10000);
    expect(averageMinor(999_999_999_999, 2)).toBe(500_000_000_000);
  });

  it('averages to the nearest minor unit', () => {
    expect(averageMinor(10, 3)).toBe(3);
    expect(averageMinor(11, 2)).toBe(6);
    expect(averageMinor(5, 0)).toBe(0);
  });

  it('formats basis points', () => {
    expect(formatBasisPoints(2534)).toBe('25.34%');
    expect(formatBasisPoints(5)).toBe('0.05%');
    expect(formatBasisPoints(-1250)).toBe('-12.50%');
  });
});

describe('formatCell / tableTotals', () => {
  const doc = { currency: { code: 'INR', locale: 'en-IN' }, dateFormat: 'dd MMM yyyy' };

  it('formats by column type', () => {
    expect(formatCell(123456, 'money', doc)).toBe('₹1,234.56');
    expect(formatCell(-500, 'money', doc, true)).toBe('-₹5.00');
    expect(formatCell(500, 'money', doc, true)).toBe('+₹5.00');
    expect(formatCell(1234, 'count', doc)).toBe('1,234');
    expect(formatCell(3333, 'percent', doc)).toBe('33.33%');
    expect(formatCell('2026-03-05', 'date', doc)).toBe('05 Mar 2026');
    expect(formatCell(null, 'money', doc)).toBe('—');
    expect(formatCell('', 'text', doc)).toBe('—');
  });

  it('totals only money and count columns marked for totals', () => {
    const totals = tableTotals({
      columns: [
        { key: 'name', label: 'Name', type: 'text', total: true },
        { key: 'n', label: 'N', type: 'count', total: true },
        { key: 'amount', label: 'Amount', type: 'money', total: true },
        { key: 'avg', label: 'Avg', type: 'money' },
        { key: 'pct', label: '%', type: 'percent', total: true },
      ],
      rows: [
        { cells: { name: 'a', n: 2, amount: 100, avg: 50, pct: 5000 } },
        { cells: { name: 'b', n: 1, amount: null, avg: 1, pct: 5000 } },
      ],
    });
    expect(totals).toEqual({ name: null, n: 3, amount: 100, avg: null, pct: null });
  });
});

describe('date ranges and grouping', () => {
  it('resolves presets relative to today', () => {
    expect(presetRange('this-month', '2026-03-15')).toEqual({ from: '2026-03-01', to: '2026-03-15' });
    expect(presetRange('last-month', '2026-03-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(presetRange('last-month', '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(presetRange('last-30-days', '2026-03-15')).toEqual({ from: '2026-02-14', to: '2026-03-15' });
    expect(presetRange('last-3-months', '2026-03-15')).toEqual({ from: '2026-01-01', to: '2026-03-15' });
    expect(presetRange('this-year', '2026-03-15')).toEqual({ from: '2026-01-01', to: '2026-03-15' });
    expect(presetRange('last-12-months', '2026-03-15')).toEqual({ from: '2025-04-01', to: '2026-03-15' });
  });

  it('validates ranges like the database', () => {
    expect(isValidRange('2026-01-01', '2026-01-01')).toBe(true);
    expect(isValidRange('2026-02-01', '2026-01-01')).toBe(false);
    expect(isValidRange('1999-12-31', '2000-01-02')).toBe(false);
    expect(isValidRange('2026-02-30', '2026-03-01')).toBe(false);
    expect(isValidRange('2000-01-01', '2010-01-07')).toBe(true); // 3660 days
    expect(isValidRange('2000-01-01', '2010-01-08')).toBe(false);
  });

  it('counts buckets the way generate_series does', () => {
    const range = { from: '2026-01-01', to: '2026-01-31' };
    expect(bucketCount(range, 'day')).toBe(31);
    expect(bucketCount(range, 'week')).toBe(5); // weeks of 29 Dec, 5, 12, 19, 26 Jan
    expect(bucketCount(range, 'month')).toBe(1);
    expect(bucketCount({ from: '2025-11-15', to: '2026-02-01' }, 'month')).toBe(4);
    expect(weekStart('2026-01-01')).toBe('2025-12-29');
    expect(weekStart('2026-01-05')).toBe('2026-01-05');
  });

  it('chooses a grouping by range length', () => {
    expect(autoBucket({ from: '2026-01-01', to: '2026-01-31' })).toBe('day');
    expect(autoBucket({ from: '2026-01-01', to: '2026-03-31' })).toBe('week');
    expect(autoBucket({ from: '2026-01-01', to: '2026-12-31' })).toBe('month');
  });
});

describe('parseReportFilters', () => {
  const today = '2026-03-15';

  it('defaults to the overview of this month', () => {
    const f = parseReportFilters({}, { today, scope: 'workspace' });
    expect(f).toMatchObject({
      type: 'overview',
      range: 'this-month',
      from: '2026-03-01',
      to: '2026-03-15',
      bucket: 'day',
      group: 'auto',
      page: 1,
    });
  });

  it('accepts a valid custom range and falls back on an invalid one', () => {
    expect(
      parseReportFilters(
        { range: 'custom', from: '2026-01-01', to: '2026-02-01' },
        { today, scope: 'workspace' },
      ),
    ).toMatchObject({ range: 'custom', from: '2026-01-01', to: '2026-02-01', bucket: 'week' });
    expect(
      parseReportFilters(
        { range: 'custom', from: '2026-02-01', to: '2026-01-01' },
        { today, scope: 'workspace' },
      ),
    ).toMatchObject({ range: 'this-month', from: '2026-03-01' });
  });

  it('ignores a grouping that would produce too many buckets', () => {
    const params = { range: 'custom', from: '2020-01-01', to: '2026-01-01', group: 'day' };
    expect(parseReportFilters(params, { today, scope: 'workspace' })).toMatchObject({
      group: 'day',
      bucket: 'month',
    });
    expect(parseReportFilters({ ...params, group: 'week' }, { today, scope: 'workspace' }).bucket).toBe(
      'week',
    );
  });

  it('drops filters that do not apply to the type or scope', () => {
    const params = { type: 'categories', category: CAT, person: CAT, method: CAT, currency: 'usd' };
    expect(parseReportFilters(params, { today, scope: 'workspace' })).toMatchObject({
      category: null,
      person: CAT,
      method: CAT,
      currency: null,
    });
    expect(parseReportFilters({ ...params, type: 'overview' }, { today, scope: 'all' })).toMatchObject({
      category: null,
      person: null,
      method: CAT,
      currency: 'USD',
    });
    expect(parseReportFilters({ type: 'workspaces' }, { today, scope: 'workspace' }).type).toBe('overview');
    expect(parseReportFilters({ workspace: CAT }, { today, scope: 'all' }).workspace).toBeNull();
    expect(parseReportFilters({ category: 'not-a-uuid' }, { today, scope: 'workspace' }).category).toBeNull();
  });

  it('round-trips through URL params', () => {
    const params = {
      workspace: CAT,
      type: 'trend',
      range: 'custom',
      from: '2026-01-01',
      to: '2026-02-01',
      group: 'month',
      page: '3',
    };
    const f = parseReportFilters(params, { today, scope: 'workspace' });
    const back = Object.fromEntries(reportFiltersToParams(f, { page: true }));
    expect(back).toEqual(params);
    expect(parseReportFilters(back, { today, scope: 'workspace' })).toEqual(f);
  });

  it('lists report types per scope', () => {
    expect(reportTypesFor('all')).toHaveLength(10);
    expect(reportTypesFor('workspace')).not.toContain('workspaces');
  });
});

describe('resolveReportScope', () => {
  const ws = (id: string, currency: string, canReport = true, name = id): MyReportWorkspace => ({
    id,
    name,
    currency,
    archived: false,
    canReport,
  });
  const list = [ws('b', 'INR'), ws('a', 'INR'), ws('c', 'USD'), ws('d', 'EUR', false)];
  const opts = { workspaceId: null, currency: null, preferredCurrency: 'USD' };

  it('reports on one workspace, or denies a member without access', () => {
    expect(resolveReportScope(list, { ...opts, workspaceId: 'c' })).toEqual({
      status: 'ok',
      scope: { kind: 'workspace', workspace: { id: 'c', name: 'c', currency: 'USD', archived: false } },
    });
    expect(resolveReportScope(list, { ...opts, workspaceId: 'd' })).toMatchObject({
      status: 'denied',
      workspace: { id: 'd' },
    });
    expect(resolveReportScope(list, { ...opts, workspaceId: 'zzz' })).toEqual({ status: 'not-found' });
  });

  it('groups all reportable workspaces by currency, most used first', () => {
    const result = resolveReportScope(list, opts);
    expect(result).toMatchObject({
      status: 'ok',
      scope: {
        kind: 'all',
        currency: 'INR',
        currencies: [
          { code: 'INR', workspaceCount: 2 },
          { code: 'USD', workspaceCount: 1 },
        ],
      },
    });
    if (result.status !== 'ok' || result.scope.kind !== 'all') throw new Error('expected all scope');
    expect(result.scope.workspaces.map((w) => w.id)).toEqual(['a', 'b']);
    expect(resolveReportScope(list, { ...opts, currency: 'USD' })).toMatchObject({
      scope: { currency: 'USD', workspaces: [{ id: 'c' }] },
    });
    // A currency with no reportable workspace falls back to the most used one.
    expect(resolveReportScope(list, { ...opts, currency: 'EUR' })).toMatchObject({
      scope: { currency: 'INR' },
    });
  });

  it('breaks ties with the preferred currency and reports empty when nothing is reportable', () => {
    expect(resolveReportScope([ws('x', 'EUR'), ws('y', 'USD')], opts)).toMatchObject({
      scope: { currency: 'USD' },
    });
    expect(resolveReportScope([ws('d', 'EUR', false)], opts)).toEqual({ status: 'empty' });
    expect(resolveReportScope([], opts)).toEqual({ status: 'empty' });
  });
});

const raw = {
  summary: {
    total_minor: 30000,
    count: 3,
    max_minor: 20000,
    my_share_minor: 10000,
    paid_by_me_minor: 20000,
    workspace_count: 1,
  },
  by_category: [
    {
      category_id: CAT,
      workspace_id: WS,
      name: 'Food',
      color: '#f97316',
      icon: 'utensils',
      total_minor: 20000,
      count: 2,
      my_share_minor: 7000,
    },
    {
      category_id: 'c2',
      workspace_id: WS,
      name: 'Travel',
      color: null,
      icon: null,
      total_minor: 10000,
      count: 1,
      my_share_minor: 3000,
    },
  ],
  by_person: [
    {
      participant_id: 'p1',
      workspace_id: WS,
      display_name: 'Asha',
      is_guest: false,
      is_me: true,
      paid_minor: 20000,
      paid_count: 2,
      share_minor: 10000,
      share_count: 3,
    },
    {
      participant_id: 'p2',
      workspace_id: WS,
      display_name: 'Guest',
      is_guest: true,
      is_me: false,
      paid_minor: 10000,
      paid_count: 1,
      share_minor: 20000,
      share_count: 3,
    },
    {
      participant_id: 'p3',
      workspace_id: WS,
      display_name: 'Idle',
      is_guest: false,
      is_me: false,
      paid_minor: 0,
      paid_count: 0,
      share_minor: 0,
      share_count: 0,
    },
  ],
  by_workspace: [
    {
      workspace_id: WS,
      name: 'Flat',
      default_currency: 'INR',
      total_minor: 30000,
      count: 3,
      my_share_minor: 10000,
    },
  ],
  by_method: [{ payment_method_id: null, name: 'Not specified', icon: null, total_minor: 30000, count: 3 }],
  trend: [
    { bucket_start: '2026-01-01', total_minor: 20000, count: 2, my_share_minor: 7000 },
    { bucket_start: '2026-02-01', total_minor: 0, count: 0, my_share_minor: 0 },
    { bucket_start: '2026-03-01', total_minor: 10000, count: 1, my_share_minor: 3000 },
  ],
};

const ctx = (over: Partial<ReportContext> = {}): ReportContext => ({
  type: 'overview',
  scopeLabel: 'Flat',
  multiWorkspace: false,
  currency: { code: 'INR', locale: 'en-IN' },
  dateFormat: 'dd MMM yyyy',
  timeZone: 'Asia/Kolkata',
  generatedAt: '2026-03-31T10:00:00Z',
  from: '2026-01-01',
  to: '2026-03-31',
  today: '2026-03-31',
  bucket: 'month',
  filters: [],
  ...over,
});

describe('report builders', () => {
  const data: ReportData = parseReportData(raw);

  it('parses the RPC JSON', () => {
    expect(data.summary.totalMinor).toBe(30000);
    expect(data.byCategory[0]).toMatchObject({ categoryId: CAT, name: 'Food', color: '#f97316' });
    expect(data.byPerson[1]).toMatchObject({ isGuest: true, isMe: false });
    expect(data.trend.map((t) => t.bucketStart)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01']);
    expect(parseReportData(null).summary.totalMinor).toBe(0);
  });

  it('builds the overview with metrics, charts and tables that agree', () => {
    const doc = buildOverviewReport(ctx(), data);
    expect(doc.title).toBe('Overview report');
    expect(doc.period).toBe('01 Jan 2026 – 31 Mar 2026');
    expect(doc.metrics.find((m) => m.label === 'Average expense')!.value).toBe(10000);
    expect(doc.charts.map((c) => c.kind)).toEqual(['columns', 'bars']);
    const [categories, trend] = doc.tables;
    expect(tableTotals(categories!)).toMatchObject({ count: 3, total: 30000 });
    expect(categories!.rows.map((r) => r.cells.share)).toEqual([6667, 3333]);
    expect(categories!.columns.map((c) => c.key)).not.toContain('workspace');
    expect(tableTotals(trend!)).toMatchObject({ total: 30000, mine: 10000 });
  });

  it('adds workspace columns for multi-workspace reports', () => {
    const doc = buildCategoriesReport(ctx({ type: 'categories', multiWorkspace: true }), data);
    expect(doc.tables[0]!.columns.map((c) => c.key)).toContain('workspace');
    expect(doc.tables[0]!.rows[0]!.cells.workspace).toBe('Flat');
    expect(doc.metrics.find((m) => m.label === 'Top category')).toMatchObject({
      value: 'Food',
      hint: '67% of spending',
    });
  });

  it('builds the people report with a zero-sum net column', () => {
    const doc = buildPeopleReport(ctx({ type: 'people' }), data);
    const table = doc.tables[0]!;
    expect(table.rows).toHaveLength(2); // idle participant left out
    expect(table.rows[0]!.cells).toMatchObject({ name: 'Asha (you)', kind: 'Member', net: 10000 });
    expect(tableTotals(table)).toMatchObject({ paid: 30000, share: 30000, net: 0 });
  });

  it('builds the trend report with a running total', () => {
    const doc = buildTrendReport(ctx({ type: 'trend' }), data);
    expect(doc.tables[0]!.rows.map((r) => r.cells.running)).toEqual([20000, 20000, 30000]);
    expect(doc.metrics.find((m) => m.label === 'Busiest month')!.value).toBe('January 2026');
    expect(doc.metrics.find((m) => m.label === 'Average per month')!.value).toBe(10000);
  });

  it('builds both balance layouts', () => {
    const single = buildBalancesReport(ctx({ type: 'balances' }), {
      kind: 'workspace',
      people: [
        {
          participantId: 'p1',
          displayName: 'Asha',
          isGuest: false,
          isMe: true,
          paidMinor: 100,
          owedMinor: 50,
          incomeReceivedMinor: 0,
          incomeShareMinor: 0,
          sentMinor: 0,
          receivedMinor: 0,
          netMinor: 50,
        },
        {
          participantId: 'p2',
          displayName: 'Ben',
          isGuest: false,
          isMe: false,
          paidMinor: 0,
          owedMinor: 50,
          incomeReceivedMinor: 0,
          incomeShareMinor: 0,
          sentMinor: 0,
          receivedMinor: 0,
          netMinor: -50,
        },
      ],
      debts: [{ fromName: 'Ben', toName: 'Asha', amountMinor: 50, involvesMe: true }],
    });
    expect(single.period).toBe('As of 31 Mar 2026');
    expect(single.metrics[0]).toMatchObject({ value: 50, signed: true });
    expect(tableTotals(single.tables[0]!).net).toBe(0);
    expect(single.tables[0]!.columns.map((c) => c.key)).not.toContain('incomeReceived');

    const withIncome = buildBalancesReport(ctx({ type: 'balances' }), {
      kind: 'workspace',
      people: [
        {
          participantId: 'p1',
          displayName: 'Asha',
          isGuest: false,
          isMe: true,
          paidMinor: 0,
          owedMinor: 0,
          incomeReceivedMinor: 100,
          incomeShareMinor: 50,
          sentMinor: 0,
          receivedMinor: 0,
          netMinor: -50,
        },
        {
          participantId: 'p2',
          displayName: 'Ben',
          isGuest: false,
          isMe: false,
          paidMinor: 0,
          owedMinor: 0,
          incomeReceivedMinor: 0,
          incomeShareMinor: 50,
          sentMinor: 0,
          receivedMinor: 0,
          netMinor: 50,
        },
      ],
      debts: [{ fromName: 'Asha', toName: 'Ben', amountMinor: 50, involvesMe: true }],
    });
    expect(tableTotals(withIncome.tables[0]!)).toMatchObject({
      incomeReceived: 100,
      incomeShare: 100,
      net: 0,
    });
    expect(withIncome.notes.at(-1)).toMatch(/income received/);

    const all = buildBalancesReport(ctx({ type: 'balances', multiWorkspace: true }), {
      kind: 'all',
      workspaces: [
        { workspaceId: WS, name: 'Flat', netMinor: 500 },
        { workspaceId: 'w2', name: 'Trip', netMinor: -200 },
      ],
    });
    expect(all.metrics.slice(0, 3).map((m) => m.value)).toEqual([500, 200, 300]);
  });

  it('builds the budgets report without totals', () => {
    const doc = buildBudgetsReport(ctx({ type: 'budgets' }), [
      {
        id: 'b1',
        name: 'Food',
        scopeLabel: 'Flat',
        period: 'monthly',
        isRecurring: true,
        periodStart: '2026-03-01',
        periodEnd: '2026-03-31',
        amountMinor: 1000,
        spentMinor: 1200,
        txCount: 3,
        href: '/b1',
      },
      {
        id: 'b2',
        name: 'Trip',
        scopeLabel: 'Personal',
        period: 'weekly',
        isRecurring: false,
        periodStart: '2026-03-30',
        periodEnd: '2026-04-05',
        amountMinor: 1000,
        spentMinor: 100,
        txCount: 1,
        href: '/b2',
      },
    ]);
    expect(doc.tables[0]!.totals).toBe(false);
    expect(doc.tables[0]!.rows[0]!.cells).toMatchObject({
      remaining: -200,
      used: 12000,
      status: 'Over budget',
    });
    expect(doc.tables[0]!.rows[1]!.cells.period).toBe('Weekly (once)');
    expect(doc.metrics.map((m) => m.value)).toEqual([2, 1, 0, 1]);
  });

  it('notes truncated transaction exports and hides partial totals', () => {
    const doc = buildTransactionsReport(ctx({ type: 'transactions' }), {
      summary: data.summary,
      rows: [
        {
          id: 'e1',
          workspaceId: WS,
          workspaceName: 'Flat',
          title: 'Dinner',
          expenseDate: '2026-03-01',
          amountMinor: 10000,
          categoryName: 'Food',
          paidByName: 'Asha',
          paymentMethodName: null,
          splitMethod: 'equal',
          participantCount: 2,
          myShareMinor: 5000,
        },
      ],
      complete: false,
      truncatedAt: 1,
    });
    expect(doc.tables[0]!.totals).toBe(false);
    expect(doc.tables[0]!.rows[0]!.cells.split).toBe('Equally, 2 people');
    expect(doc.notes[0]).toMatch(/Only the newest 1 expenses/);
  });
});
