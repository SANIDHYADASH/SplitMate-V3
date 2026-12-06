/**
 * Renderer-neutral report model. Every report (web page, PDF, Excel) is built once as a `ReportDocument`
 * and each renderer only lays it out, so the three outputs always show the same figures.
 *
 * Cell values are raw: money in integer minor units, percentages in basis points (1 % = 100),
 * dates as yyyy-MM-dd strings. Formatting happens at the edge (`formatCell`).
 */
import { formatDay } from '@/lib/format/date';
import { formatMoney, sumMinor, type CurrencyFormat } from '@/lib/domain/money';

export type ColumnType = 'text' | 'money' | 'count' | 'percent' | 'date';

export type ReportColumn = {
  key: string;
  label: string;
  type: ColumnType;
  /** Money shown with an explicit + / − sign (balances). */
  signed?: boolean;
  /** Included in the totals row (money and count columns only). */
  total?: boolean;
  /** Relative width hint for PDF and Excel layouts (default 1; text columns 2). */
  width?: number;
};

export type CellValue = string | number | null;

export type ReportRow = { cells: Record<string, CellValue>; href?: string };

export type ReportTable = {
  id: string;
  title: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** Show a totals row (only meaningful when `rows` is the complete result). */
  totals: boolean;
  emptyMessage: string;
};

export type ReportMetric = {
  label: string;
  value: CellValue;
  type: ColumnType;
  signed?: boolean;
  hint?: string;
};

export type ChartPointModel = { key: string; label: string; valueMinor: number };
export type BarItemModel = { key: string; label: string; valueMinor: number; color: string | null };

export type ReportChart =
  | { kind: 'columns'; id: string; title: string; points: ChartPointModel[] }
  | { kind: 'bars'; id: string; title: string; items: BarItemModel[]; total: number };

export type ReportFilterLabel = { label: string; value: string };

export type ReportDocument = {
  type: string;
  title: string;
  /** Workspace name or "All INR workspaces". */
  subtitle: string;
  /** "1 Jan 2026 – 31 Mar 2026" or "As of 6 Dec 2026". */
  period: string;
  generatedAt: string;
  timeZone: string;
  dateFormat: string;
  currency: CurrencyFormat;
  filters: ReportFilterLabel[];
  metrics: ReportMetric[];
  charts: ReportChart[];
  tables: ReportTable[];
  notes: string[];
};

/** `part / whole` in basis points, rounded half up with integer maths. Null when there is no whole. */
export function basisPoints(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  const scaled = BigInt(part) * 20_000n;
  const doubled = scaled / BigInt(whole);
  return Number(doubled >= 0n ? (doubled + 1n) / 2n : (doubled - 1n) / 2n);
}

/** Integer average rounded half up (minor units). Zero when there is nothing to average. */
export function averageMinor(total: number, count: number): number {
  if (count <= 0) return 0;
  const doubled = (BigInt(total) * 2n) / BigInt(count);
  return Number(doubled >= 0n ? (doubled + 1n) / 2n : (doubled - 1n) / 2n);
}

/** "25.34%" from 2534 basis points. */
export function formatBasisPoints(bp: number): string {
  const sign = bp < 0 ? '-' : '';
  const abs = Math.abs(bp);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}%`;
}

const countFormat = new Intl.NumberFormat('en-US');

/** Display string for a cell; the same function feeds the web page and the PDF. */
export function formatCell(
  value: CellValue,
  type: ColumnType,
  doc: Pick<ReportDocument, 'currency' | 'dateFormat'>,
  signed = false,
): string {
  if (value === null || value === '') return '—';
  if (typeof value === 'string') return type === 'date' ? formatDay(value, doc.dateFormat) : value;
  switch (type) {
    case 'money':
      return formatMoney(value, doc.currency, { signed });
    case 'percent':
      return formatBasisPoints(value);
    case 'count':
      return countFormat.format(value);
    default:
      return String(value);
  }
}

/** Totals for the columns marked `total`, keyed by column; null for the rest. */
export function tableTotals(table: Pick<ReportTable, 'columns' | 'rows'>): Record<string, number | null> {
  const totals: Record<string, number | null> = {};
  for (const column of table.columns) {
    if (!column.total || (column.type !== 'money' && column.type !== 'count')) {
      totals[column.key] = null;
      continue;
    }
    totals[column.key] = sumMinor(
      table.rows.map((r) => r.cells[column.key]).filter((v): v is number => typeof v === 'number'),
    );
  }
  return totals;
}

/** Column width hint with defaults. */
export function columnWidth(column: ReportColumn): number {
  return column.width ?? (column.type === 'text' ? 2 : 1);
}
