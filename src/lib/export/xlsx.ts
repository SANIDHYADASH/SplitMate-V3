import ExcelJS from 'exceljs';
import { minorToDecimal } from '@/lib/domain/money';
import { generatedLabel } from '@/lib/reports/build';
import {
  columnWidth,
  formatCell,
  tableTotals,
  type CellValue,
  type ColumnType,
  type ReportColumn,
  type ReportDocument,
  type ReportTable,
} from '@/lib/reports/model';

const BRAND = 'FF0F766E';
const HEADER_FILL = 'FFE6F2F1';
const MUTED = 'FF6B7280';

/** Row of the column headers in every table sheet (rows above hold the title). */
export const XLSX_HEADER_ROW = 4;

/** date-fns profile patterns ("dd MMM yyyy") → Excel number formats ("dd mmm yyyy"). */
function excelDateFormat(pattern: string): string {
  return pattern.replace(/M/g, 'm');
}

function numberFormat(type: ColumnType, signed: boolean, datePattern: string): string | undefined {
  switch (type) {
    case 'money':
      return signed ? '+#,##0.00;-#,##0.00;0.00' : '#,##0.00;-#,##0.00';
    case 'count':
      return '#,##0';
    case 'percent':
      return '0.00%';
    case 'date':
      return excelDateFormat(datePattern);
    default:
      return undefined;
  }
}

/** Raw report value → Excel cell value (money as major units, percent as a fraction, dates as Date). */
function excelValue(value: CellValue, type: ColumnType): ExcelJS.CellValue {
  if (value === null || value === '') return null;
  if (type === 'money' && typeof value === 'number') return Number(minorToDecimal(value));
  if (type === 'percent' && typeof value === 'number') return value / 10_000;
  if (type === 'date' && typeof value === 'string') {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(Date.UTC(y!, m! - 1, d!));
  }
  return value;
}

/** Excel sheet names: ≤ 31 chars, no []:*?/\ and unique within the workbook. */
function sheetName(title: string, used: Set<string>): string {
  const base =
    title
      .replace(/[[\]:*?/\\]/g, ' ')
      .trim()
      .slice(0, 28) || 'Sheet';
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`;
  used.add(name.toLowerCase());
  return name;
}

function columnLetter(index: number): string {
  let n = index;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function headerLabel(column: ReportColumn, currency: string): string {
  return column.type === 'money' ? `${column.label} (${currency})` : column.label;
}

function writeTitle(sheet: ExcelJS.Worksheet, doc: ReportDocument, title: string, width: number) {
  sheet.getCell('A1').value = `SplitMate · ${title}`;
  sheet.getCell('A1').font = { bold: true, size: 14, color: { argb: BRAND } };
  sheet.getCell('A2').value = `${doc.subtitle} · ${doc.period}`;
  sheet.getCell('A2').font = { color: { argb: MUTED } };
  if (width > 1) {
    sheet.mergeCells(1, 1, 1, width);
    sheet.mergeCells(2, 1, 2, width);
  }
}

function addTableSheet(
  workbook: ExcelJS.Workbook,
  doc: ReportDocument,
  table: ReportTable,
  used: Set<string>,
) {
  const sheet = workbook.addWorksheet(sheetName(table.title, used), {
    views: [{ state: 'frozen', xSplit: 1, ySplit: XLSX_HEADER_ROW }],
    pageSetup: {
      orientation: table.columns.length > 6 ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
    headerFooter: { oddFooter: `&L${doc.title}&RPage &P of &N` },
  });
  const columns = table.columns;
  writeTitle(sheet, doc, table.title, columns.length);

  columns.forEach((column, i) => {
    const col = sheet.getColumn(i + 1);
    col.width = Math.min(48, 10 + columnWidth(column) * 7);
    const fmt = numberFormat(column.type, column.signed ?? false, doc.dateFormat);
    if (fmt) col.numFmt = fmt;
    if (column.type !== 'text' && column.type !== 'date') col.alignment = { horizontal: 'right' };
  });

  const header = sheet.getRow(XLSX_HEADER_ROW);
  columns.forEach((column, i) => {
    const cell = header.getCell(i + 1);
    cell.value = headerLabel(column, doc.currency.code);
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    cell.border = { bottom: { style: 'thin', color: { argb: BRAND } } };
    cell.alignment = { horizontal: column.type === 'text' || column.type === 'date' ? 'left' : 'right' };
  });

  const firstData = XLSX_HEADER_ROW + 1;
  if (table.rows.length === 0) {
    sheet.getCell(firstData, 1).value = table.emptyMessage;
    sheet.getCell(firstData, 1).font = { italic: true, color: { argb: MUTED } };
    return;
  }

  table.rows.forEach((row, r) => {
    const excelRow = sheet.getRow(firstData + r);
    columns.forEach((column, i) => {
      excelRow.getCell(i + 1).value = excelValue(row.cells[column.key] ?? null, column.type);
    });
  });
  const lastData = firstData + table.rows.length - 1;
  sheet.autoFilter = {
    from: { row: XLSX_HEADER_ROW, column: 1 },
    to: { row: lastData, column: columns.length },
  };

  if (table.totals) {
    const totals = tableTotals(table);
    const totalRow = sheet.getRow(lastData + 1);
    totalRow.getCell(1).value = 'Total';
    columns.forEach((column, i) => {
      const total = totals[column.key];
      if (total === null || total === undefined || i === 0) return;
      const letter = columnLetter(i + 1);
      // SUBTOTAL(109, …) sums only the rows left visible by the auto filter.
      totalRow.getCell(i + 1).value = {
        formula: `SUBTOTAL(109,${letter}${firstData}:${letter}${lastData})`,
        result: excelValue(total, column.type) as number,
      };
    });
    totalRow.font = { bold: true };
    totalRow.eachCell((cell) => {
      cell.border = { top: { style: 'thin', color: { argb: BRAND } } };
    });
  }
}

function addSummarySheet(workbook: ExcelJS.Workbook, doc: ReportDocument, used: Set<string>) {
  const sheet = workbook.addWorksheet(sheetName('Summary', used), {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  sheet.getColumn(1).width = 28;
  sheet.getColumn(2).width = 48;
  writeTitle(sheet, doc, doc.title, 2);
  sheet.getCell('A3').value = generatedLabel(doc);
  sheet.getCell('A3').font = { color: { argb: MUTED }, size: 9 };

  let row = 5;
  const section = (title: string) => {
    sheet.getCell(row, 1).value = title;
    sheet.getCell(row, 1).font = { bold: true, color: { argb: BRAND } };
    row += 1;
  };

  section('Key figures');
  for (const metric of doc.metrics) {
    sheet.getCell(row, 1).value = metric.label;
    const cell = sheet.getCell(row, 2);
    if (metric.type === 'text' || metric.type === 'date') {
      cell.value = formatCell(metric.value, metric.type, doc);
    } else if (metric.type === 'money') {
      cell.value = excelValue(metric.value, metric.type);
      const code = `"${doc.currency.code} "`;
      cell.numFmt = metric.signed
        ? `${code}+#,##0.00;${code}-#,##0.00;${code}0.00`
        : `${code}#,##0.00;${code}-#,##0.00`;
    } else {
      cell.value = excelValue(metric.value, metric.type);
      const fmt = numberFormat(metric.type, false, doc.dateFormat);
      if (fmt) cell.numFmt = fmt;
    }
    cell.alignment = { horizontal: 'left' };
    if (metric.hint) cell.note = metric.hint;
    row += 1;
  }

  row += 1;
  section('Report details');
  const details: Array<[string, string]> = [
    ['Scope', doc.subtitle],
    ['Period', doc.period],
    ['Currency', doc.currency.code],
    ...doc.filters.map((f): [string, string] => [f.label, f.value]),
  ];
  for (const [label, value] of details) {
    sheet.getCell(row, 1).value = label;
    sheet.getCell(row, 2).value = value;
    sheet.getCell(row, 2).alignment = { wrapText: true, vertical: 'top' };
    row += 1;
  }

  if (doc.notes.length > 0) {
    row += 1;
    section('Notes');
    for (const note of doc.notes) {
      sheet.getCell(row, 1).value = note;
      sheet.mergeCells(row, 1, row, 2);
      sheet.getCell(row, 1).alignment = { wrapText: true, vertical: 'top' };
      sheet.getRow(row).height = 30;
      row += 1;
    }
  }
}

/** Multi-sheet workbook: a summary sheet plus one sheet per table. */
export async function renderReportXlsx(doc: ReportDocument): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SplitMate';
  workbook.title = doc.title;
  workbook.subject = doc.subtitle;
  workbook.created = new Date(doc.generatedAt);
  const used = new Set<string>();
  addSummarySheet(workbook, doc, used);
  for (const table of doc.tables) addTableSheet(workbook, doc, table, used);
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
