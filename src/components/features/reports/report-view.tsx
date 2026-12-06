import Link from 'next/link';
import { BarChart3, Inbox, Table2, TrendingUp } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ColumnChart } from '@/components/shared/charts';
import { EmptyState } from '@/components/shared/empty-state';
import { Stagger } from '@/components/shared/motion';
import { formatMoney } from '@/lib/domain/money';
import { shareOf } from '@/lib/domain/insights';
import {
  formatBasisPoints,
  basisPoints,
  formatCell,
  tableTotals,
  type ReportChart,
  type ReportColumn,
  type ReportDocument,
  type ReportTable,
} from '@/lib/reports/model';
import { cn } from '@/lib/utils';

const numeric = (column: ReportColumn) =>
  column.type === 'money' || column.type === 'count' || column.type === 'percent';

/** Green for money in, red for money out on signed columns (e.g. net balances). */
function signTone(column: ReportColumn, value: unknown): string | false {
  if (!column.signed || typeof value !== 'number' || value === 0) return false;
  return value > 0 ? 'text-success' : 'text-destructive';
}

function CardTitle({ icon: Icon, tone, children }: { icon: typeof Inbox; tone: string; children: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg', tone)} aria-hidden>
        <Icon className="size-3.5" />
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

function ChartCard({ chart, doc }: { chart: ReportChart; doc: ReportDocument }) {
  return (
    <section className="accent-top h-full overflow-hidden rounded-xl border bg-card p-4 shadow-elev-1 transition-shadow duration-300 hover:shadow-elev-2 sm:p-5">
      <h3 className="mb-4 text-sm font-semibold text-foreground">
        {chart.kind === 'columns' ? (
          <CardTitle icon={TrendingUp} tone="bg-primary/12 text-primary">
            {chart.title}
          </CardTitle>
        ) : (
          <CardTitle icon={BarChart3} tone="bg-chart-2/15 text-[oklch(0.5_0.1_185)] dark:text-chart-2">
            {chart.title}
          </CardTitle>
        )}
      </h3>
      {chart.kind === 'columns' ? (
        chart.points.every((p) => p.valueMinor === 0) ? (
          <p className="py-10 text-center text-sm font-medium text-foreground/70">
            Nothing spent in this period.
          </p>
        ) : (
          <ColumnChart data={chart.points} currency={doc.currency} caption={chart.title} />
        )
      ) : chart.items.length === 0 ? (
        <p className="py-10 text-center text-sm font-medium text-foreground/70">
          Nothing to show for this period.
        </p>
      ) : (
        <BarList chart={chart} doc={doc} />
      )}
    </section>
  );
}

function BarList({ chart, doc }: { chart: Extract<ReportChart, { kind: 'bars' }>; doc: ReportDocument }) {
  const max = Math.max(0, ...chart.items.map((i) => i.valueMinor));
  return (
    <ul className="space-y-3">
      {chart.items.map((item, i) => {
        const share = basisPoints(item.valueMinor, chart.total);
        return (
          <li key={item.key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color ?? 'var(--primary)' }}
                />
                <span className="truncate font-medium">{item.label}</span>
              </span>
              <span className="money shrink-0 font-semibold">
                {formatMoney(item.valueMinor, doc.currency)}
                {share !== null && (
                  <span className="ml-2 text-xs font-medium text-foreground/70">
                    {formatBasisPoints(share)}
                  </span>
                )}
              </span>
            </div>
            <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full origin-left rounded-full motion-safe:animate-grow-x"
                style={{
                  width: `${max > 0 ? shareOf(Math.max(0, item.valueMinor), max) : 0}%`,
                  backgroundColor: item.color ?? 'var(--primary)',
                  animationDelay: `${i * 50}ms`,
                }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function TableCard({ table, doc }: { table: ReportTable; doc: ReportDocument }) {
  const totals = table.totals && table.rows.length > 0 ? tableTotals(table) : null;
  return (
    <section className="accent-top overflow-hidden rounded-xl border bg-card shadow-elev-1">
      <h3 className="border-b px-4 py-3 text-sm font-semibold text-foreground">
        <CardTitle icon={Table2} tone="bg-chart-5/12 text-chart-5">
          {table.title}
        </CardTitle>
      </h3>
      {table.rows.length === 0 ? (
        <EmptyState variant="inline" icon={Inbox} title={table.emptyMessage} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {table.columns.map((column, i) => (
                <TableHead
                  key={column.key}
                  className={cn(
                    numeric(column) && 'text-right',
                    i === 0 && 'pl-4',
                    i === table.columns.length - 1 && 'pr-4',
                  )}
                >
                  {column.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.map((row, r) => (
              <TableRow key={r}>
                {table.columns.map((column, i) => {
                  const raw = row.cells[column.key] ?? null;
                  const text = formatCell(raw, column.type, doc, column.signed);
                  return (
                    <TableCell
                      key={column.key}
                      className={cn(
                        'font-medium text-foreground',
                        numeric(column) ? 'money text-right whitespace-nowrap' : 'max-w-72 truncate',
                        column.type === 'date' && 'whitespace-nowrap text-foreground/75',
                        i === 0 && 'pl-4 font-semibold',
                        i === table.columns.length - 1 && 'pr-4',
                        signTone(column, raw),
                      )}
                    >
                      {i === 0 && row.href ? (
                        <Link
                          href={row.href}
                          className="transition-colors hover:text-primary hover:underline"
                        >
                          {text}
                        </Link>
                      ) : (
                        text
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
          {totals && (
            <TableFooter>
              <TableRow>
                {table.columns.map((column, i) => (
                  <TableCell
                    key={column.key}
                    className={cn(
                      'font-bold text-foreground',
                      numeric(column) && 'money text-right whitespace-nowrap',
                      i === 0 && 'pl-4 text-accent-foreground dark:text-primary',
                      i === table.columns.length - 1 && 'pr-4',
                      signTone(column, totals[column.key]),
                    )}
                  >
                    {i === 0
                      ? 'Total'
                      : totals[column.key] === null
                        ? ''
                        : formatCell(totals[column.key]!, column.type, doc, column.signed)}
                  </TableCell>
                ))}
              </TableRow>
            </TableFooter>
          )}
        </Table>
      )}
    </section>
  );
}

/** Renders a report document: charts, tables and notes (the same model the exports use). */
export function ReportView({ doc, footer }: { doc: ReportDocument; footer?: React.ReactNode }) {
  return (
    <Stagger className="space-y-6">
      {doc.charts.length > 0 && (
        <div className={cn('grid gap-4', doc.charts.length > 1 && 'lg:grid-cols-2')}>
          {doc.charts.map((chart) => (
            <ChartCard key={chart.id} chart={chart} doc={doc} />
          ))}
        </div>
      )}

      {doc.tables.map((table) => (
        <TableCard key={table.id} table={table} doc={doc} />
      ))}

      {footer}

      {doc.notes.length > 0 && (
        <ul className="space-y-1 text-xs font-medium text-foreground/70">
          {doc.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </Stagger>
  );
}
