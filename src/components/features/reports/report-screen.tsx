import { ChevronRight } from 'lucide-react';
import { Pagination } from '@/components/features/expenses/expense-list';
import {
  ReportExportMenu,
  ReportTypeSelect,
  ReportWorkspaceSelect,
} from '@/components/features/reports/report-controls';
import { ReportFiltersBar } from '@/components/features/reports/report-filters';
import { REPORT_ICONS } from '@/components/features/reports/report-icons';
import { ReportView } from '@/components/features/reports/report-view';
import {
  REPORT_META,
  reportFiltersToParams,
  reportTypesFor,
  type ReportFilters,
  type ReportScopeKind,
  type ReportType,
} from '@/lib/reports/filters';
import type { ReportDocument } from '@/lib/reports/model';

type Option = { id: string; name: string };
export type WorkspaceOption = { id: string; name: string; archived: boolean };

/** Range params that survive a change of report or workspace. */
function carryParams(filters: Pick<ReportFilters, 'range' | 'from' | 'to'>): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.range !== 'this-month') params.set('range', filters.range);
  if (filters.range === 'custom') {
    params.set('from', filters.from);
    params.set('to', filters.to);
  }
  return params;
}

/** "Reports › Transactions  [workspace ▾]   [export]" — also used for the empty and locked states. */
export function ReportHeader({
  type,
  workspaceId,
  workspaces,
  filters,
  description,
  exportHref,
}: {
  type: ReportType;
  workspaceId: string | null;
  workspaces: WorkspaceOption[];
  filters: ReportFilters;
  description?: React.ReactNode;
  exportHref?: string;
}) {
  const scope: ReportScopeKind = workspaceId ? 'workspace' : 'all';
  const Icon = REPORT_ICONS[type];
  const switchQuery = carryParams(filters);
  if (workspaceId) switchQuery.set('workspace', workspaceId);
  if (filters.currency) switchQuery.set('currency', filters.currency);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="flex min-w-0 items-center gap-2 text-2xl font-semibold tracking-tight">
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-primary to-chart-5 text-primary-foreground shadow-elev-2 ring-1 ring-white/20"
            >
              <Icon className="size-4.5" />
            </span>
            <span className="text-primary/80">Reports</span>
            <ChevronRight className="size-5 shrink-0 text-primary/40" aria-hidden />
            <span className="truncate pb-0.5 text-gradient">{REPORT_META[type].title}</span>
          </h1>
          <ReportWorkspaceSelect
            type={type}
            value={workspaceId}
            workspaces={workspaces}
            carry={carryParams(filters).toString()}
          />
        </div>
        {exportHref && <ReportExportMenu href={exportHref} />}
      </div>
      {description && <p className="text-sm font-medium text-foreground/70">{description}</p>}
      <ReportTypeSelect value={type} types={reportTypesFor(scope)} query={switchQuery.toString()} />
    </div>
  );
}

/** The report page body: header, filters and the rendered report. */
export function ReportScreen({
  workspaces,
  filters,
  document,
  totalRows,
  pageSize,
  options,
}: {
  workspaces: WorkspaceOption[];
  filters: ReportFilters;
  document: ReportDocument;
  /** Ledger reports: rows across all pages. */
  totalRows: number | null;
  pageSize: number;
  options: {
    categories?: Option[];
    people?: Option[];
    paymentMethods: Option[];
    currencies?: Array<{ code: string; workspaceCount: number }>;
  };
}) {
  const basePath = `/reports/${filters.type}`;
  const scope: ReportScopeKind = filters.workspace ? 'workspace' : 'all';
  const query = reportFiltersToParams(filters, { type: false });
  const pageCount = totalRows !== null ? Math.max(1, Math.ceil(totalRows / pageSize)) : 1;
  const hrefFor = (page: number) => {
    const params = new URLSearchParams(query);
    if (page > 1) params.set('page', String(page));
    return `${basePath}?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      <ReportHeader
        type={filters.type}
        workspaceId={filters.workspace}
        workspaces={workspaces}
        filters={filters}
        exportHref={`/api/reports/export?${reportFiltersToParams(filters).toString()}`}
        description={
          <>
            {document.subtitle}
            <span className="mx-2 text-foreground/40" aria-hidden>
              ·
            </span>
            {document.period}
          </>
        }
      />

      <ReportFiltersBar
        basePath={basePath}
        filters={filters}
        scope={scope}
        categories={options.categories}
        people={options.people}
        paymentMethods={options.paymentMethods}
        currencies={options.currencies}
      />

      <ReportView
        doc={document}
        footer={
          totalRows !== null && pageCount > 1 ? (
            <Pagination page={Math.min(filters.page, pageCount)} pageCount={pageCount} hrefFor={hrefFor} />
          ) : null
        }
      />
    </div>
  );
}
