import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { paginateRows, pdfOrientation, renderReportPdf } from '@/lib/export/pdf';
import { renderReportXlsx, XLSX_HEADER_ROW } from '@/lib/export/xlsx';
import {
  buildBudgetsReport,
  buildOverviewReport,
  buildPeopleReport,
  buildTransactionsReport,
  parseReportData,
  type ReportContext,
  type TransactionRow,
} from '@/lib/reports/build';
import type { ReportDocument } from '@/lib/reports/model';

const WS = '11111111-1111-4111-8111-111111111111';

const data = parseReportData({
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
      category_id: 'c1',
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
      display_name: 'Ravi',
      is_guest: true,
      is_me: false,
      paid_minor: 10000,
      paid_count: 1,
      share_minor: 20000,
      share_count: 3,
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
});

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
  filters: [{ label: 'Grouped by', value: 'Month' }],
  ...over,
});

function transactions(n: number): TransactionRow[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `e${i}`,
    workspaceId: WS,
    workspaceName: 'Flat',
    title:
      i % 7 === 0
        ? `Weekend trip ₹ fuel, tolls, snacks and parking at the hill station #${i + 1}`
        : `Groceries #${i + 1}`,
    expenseDate: `2026-03-${String((i % 28) + 1).padStart(2, '0')}`,
    amountMinor: 10_000 + i,
    categoryName: 'Food',
    paidByName: i % 2 ? 'Ravi' : 'Asha',
    paymentMethodName: i % 3 ? 'UPI' : null,
    splitMethod: 'equal',
    participantCount: 2,
    myShareMinor: 5_000,
  }));
}

async function readWorkbook(bytes: Uint8Array) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  return workbook;
}

const pdfText = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const pageCount = (bytes: Uint8Array) => pdfText(bytes).match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;

describe('Excel export', () => {
  it('writes a summary sheet plus one sheet per table', async () => {
    const doc = buildOverviewReport(ctx(), data);
    const workbook = await readWorkbook(await renderReportXlsx(doc));
    expect(workbook.worksheets.map((s) => s.name)).toEqual([
      'Summary',
      'Spending by category',
      'Spending over time',
    ]);
    expect(workbook.creator).toBe('SplitMate');

    const summary = workbook.getWorksheet('Summary')!;
    expect(summary.getCell('A1').value).toBe('SplitMate · Overview report');
    const labels = summary.getColumn(1).values;
    expect(labels).toContain('Total spent');
    expect(labels).toContain('Grouped by');
    const totalRow = labels.indexOf('Total spent');
    expect(summary.getCell(totalRow, 2).value).toBe(300);
    expect(summary.getCell(totalRow, 2).numFmt).toBe('"INR "#,##0.00;"INR "-#,##0.00');
  });

  it('formats table sheets with frozen header, filter, number formats and SUBTOTAL totals', async () => {
    const doc = buildOverviewReport(ctx(), data);
    const workbook = await readWorkbook(await renderReportXlsx(doc));
    const sheet = workbook.getWorksheet('Spending by category')!;

    expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: XLSX_HEADER_ROW });
    const header = sheet.getRow(XLSX_HEADER_ROW).values as unknown[];
    expect(header.slice(1)).toEqual(['Category', 'Expenses', 'Total (INR)', '% of total']);
    expect(sheet.autoFilter).toBe('A4:D6');

    // Food row: money in major units, percent as a fraction.
    expect(sheet.getCell('A5').value).toBe('Food');
    expect(sheet.getCell('C5').value).toBe(200);
    expect(sheet.getCell('C5').numFmt).toBe('#,##0.00;-#,##0.00');
    expect(sheet.getCell('D5').value).toBeCloseTo(0.6667, 6);
    expect(sheet.getCell('D5').numFmt).toBe('0.00%');

    expect(sheet.getCell('A7').value).toBe('Total');
    expect(sheet.getCell('B7').value).toMatchObject({ formula: 'SUBTOTAL(109,B5:B6)', result: 3 });
    expect(sheet.getCell('C7').value).toMatchObject({ formula: 'SUBTOTAL(109,C5:C6)', result: 300 });
    expect(sheet.getCell('D7').value).toBeNull();
  });

  it('writes signed money, real dates and no totals where sums are meaningless', async () => {
    const people = await readWorkbook(
      await renderReportXlsx(buildPeopleReport(ctx({ type: 'people' }), data)),
    );
    const peopleSheet = people.worksheets[1]!;
    const headers = (peopleSheet.getRow(XLSX_HEADER_ROW).values as unknown[]).slice(1);
    const net = headers.indexOf('Paid − share (INR)') + 1;
    expect(net).toBeGreaterThan(0);
    expect(peopleSheet.getCell(5, net).value).toBe(100);
    expect(peopleSheet.getCell(5, net).numFmt).toBe('+#,##0.00;-#,##0.00;0.00');

    const budgets = await readWorkbook(
      await renderReportXlsx(
        buildBudgetsReport(ctx({ type: 'budgets' }), [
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
        ]),
      ),
    );
    const sheet = budgets.worksheets[1]!;
    const headerValues = (sheet.getRow(XLSX_HEADER_ROW).values as unknown[]).slice(1);
    const from = headerValues.indexOf('From') + 1;
    const start = sheet.getCell(5, from);
    expect(start.value).toEqual(new Date(Date.UTC(2026, 2, 1)));
    expect(start.numFmt).toBe('dd mmm yyyy');
    expect(sheet.rowCount).toBe(5); // no totals row
  });

  it('shows the empty message and keeps sheet names valid and unique', async () => {
    const doc = buildOverviewReport(ctx(), parseReportData(null));
    const table = doc.tables[0]!;
    const extra: ReportDocument = {
      ...doc,
      tables: [
        { ...table, rows: [], title: 'Who owes whom: a/very [long] title*?' },
        { ...table, rows: [], title: 'Who owes whom: a/very [long] title*?' },
      ],
    };
    const workbook = await readWorkbook(await renderReportXlsx(extra));
    const names = workbook.worksheets.map((s) => s.name);
    expect(names).toHaveLength(3);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(3);
    for (const name of names) {
      expect(name.length).toBeLessThanOrEqual(31);
      expect(name).not.toMatch(/[[\]:*?/\\]/);
    }
    expect(workbook.worksheets[1]!.getCell(XLSX_HEADER_ROW + 1, 1).value).toBe('No expenses in this period.');
  });

  it('exports 10,000 transactions with an exact total', async () => {
    const rows = transactions(10_000);
    const doc = buildTransactionsReport(ctx({ type: 'transactions' }), {
      summary: data.summary,
      rows,
      complete: true,
    });
    const workbook = await readWorkbook(await renderReportXlsx(doc));
    const sheet = workbook.getWorksheet('Transactions')!;
    expect(sheet.rowCount).toBe(XLSX_HEADER_ROW + 10_000 + 1);
    const headers = (sheet.getRow(XLSX_HEADER_ROW).values as unknown[]).slice(1);
    const amount = headers.indexOf('Amount (INR)') + 1;
    const total = sheet.getCell(XLSX_HEADER_ROW + 10_001, amount).value as { result: number };
    // Σ (10000 + i) for i < 10000 = 100,000,000 + 49,995,000 minor units.
    expect(total.result).toBe(1_499_950);
  });
});

describe('PDF export', () => {
  it('renders a valid single-page PDF with the bundled font', async () => {
    const bytes = await renderReportPdf(buildOverviewReport(ctx(), data));
    const text = pdfText(bytes);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toMatch(/\/BaseFont\s*\/[A-Z]{6}\+Geist/);
    expect(pageCount(bytes)).toBe(1);
  });

  it('paginates long ledgers', async () => {
    const doc = buildTransactionsReport(ctx({ type: 'transactions' }), {
      summary: data.summary,
      rows: transactions(1000),
      complete: true,
    });
    const bytes = await renderReportPdf(doc);
    // Summary page + the ledger over pre-split pages; a wrong height estimate would add overflow pages.
    const pages = paginateRows(doc.tables[0]!, doc, pdfOrientation(doc));
    expect(pdfOrientation(doc)).toBe('landscape');
    expect(pages.flat()).toHaveLength(1000);
    expect(pages.length).toBeGreaterThan(20);
    expect(pageCount(bytes)).toBe(1 + pages.length);
    expect(pdfText(bytes).trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('renders empty reports', async () => {
    const bytes = await renderReportPdf(buildOverviewReport(ctx(), parseReportData(null)));
    expect(pageCount(bytes)).toBe(1);
  });
});
