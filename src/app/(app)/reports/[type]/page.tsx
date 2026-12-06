import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Lock, PieChart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared/empty-state';
import { ReportHeader, ReportScreen } from '@/components/features/reports/report-screen';
import { todayIn } from '@/lib/format/date';
import { isReportType, parseReportFilters, REPORT_META, reportFiltersToParams } from '@/lib/reports/filters';
import { resolveReportScope } from '@/lib/reports/scope';
import { getMyPreferences } from '@/server/queries/expenses';
import {
  listReportPaymentMethods,
  listReportWorkspaces,
  loadReport,
  REPORT_PAGE_SIZE,
} from '@/server/queries/reports';
import { listCategories, listParticipants } from '@/server/queries/workspaces';
import { requireUserId } from '@/lib/auth/session';

export async function generateMetadata({ params }: PageProps<'/reports/[type]'>): Promise<Metadata> {
  const { type } = await params;
  return { title: isReportType(type) ? `${REPORT_META[type].title} · Reports` : 'Reports' };
}

export default async function ReportPage({ params, searchParams }: PageProps<'/reports/[type]'>) {
  const [{ type }, query, prefs, myWorkspaces] = await Promise.all([
    params,
    searchParams,
    getMyPreferences(),
    listReportWorkspaces(),
  ]);
  if (!isReportType(type)) notFound();

  const today = todayIn(prefs.timeZone);
  const requested = { ...query, type };
  const workspaceId = parseReportFilters(requested, { today, scope: 'workspace' }).workspace;
  const resolved = resolveReportScope(myWorkspaces, {
    workspaceId,
    currency: parseReportFilters(requested, { today, scope: 'all' }).currency,
    preferredCurrency: prefs.currency,
  });
  if (resolved.status === 'not-found') notFound();

  const scopeKind = workspaceId ? 'workspace' : 'all';
  const filters = parseReportFilters(requested, { today, scope: scopeKind });
  // e.g. the cross-workspace "Workspaces" report asked for with one workspace selected.
  if (filters.type !== type) {
    redirect(`/reports/${filters.type}?${reportFiltersToParams(filters, { type: false }).toString()}`);
  }

  // The switcher lists workspaces the caller may report on, plus the selected one.
  const workspaces = myWorkspaces
    .filter((w) => w.canReport || w.id === workspaceId)
    .map(({ id, name, archived }) => ({ id, name, archived }));

  if (resolved.status !== 'ok') {
    return (
      <div className="space-y-8">
        <ReportHeader type={type} workspaceId={workspaceId} workspaces={workspaces} filters={filters} />
        {resolved.status === 'denied' ? (
          <EmptyState
            icon={Lock}
            title="Reports are limited to owners and admins"
            description={`The owner of ${resolved.workspace.name} has not shared reports with members.`}
            action={
              <Button asChild variant="outline">
                <Link href={`/reports/${type}`}>View all workspaces</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={PieChart}
            title="No reports yet"
            description="Reports cover the workspaces you belong to and are allowed to report on. Create or join a workspace to get started."
            action={
              <Button asChild>
                <Link href="/workspaces">Go to workspaces</Link>
              </Button>
            }
          />
        )}
      </div>
    );
  }

  const { scope } = resolved;
  const wsId = scope.kind === 'workspace' ? scope.workspace.id : null;
  const [{ document, totalRows }, paymentMethods, categories, participants, userId] = await Promise.all([
    loadReport(scope, filters, 'web', prefs),
    listReportPaymentMethods(scope),
    wsId ? listCategories(wsId) : [],
    wsId ? listParticipants(wsId) : [],
    requireUserId(),
  ]);

  return (
    <ReportScreen
      workspaces={workspaces}
      filters={filters}
      document={document}
      totalRows={totalRows}
      pageSize={REPORT_PAGE_SIZE}
      options={{
        paymentMethods,
        currencies: scope.kind === 'all' ? scope.currencies : undefined,
        categories: categories.map((c) => ({
          id: c.id,
          name: c.archived_at ? `${c.name} (archived)` : c.name,
        })),
        people: participants.map((p) => ({
          id: p.id,
          name: `${p.displayName}${p.userId === userId ? ' (you)' : ''}${p.archivedAt ? ' (archived)' : ''}`,
        })),
      }}
    />
  );
}
