import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUserId } from '@/lib/auth/session';
import { renderReportPdf } from '@/lib/export/pdf';
import { renderReportXlsx } from '@/lib/export/xlsx';
import { todayIn } from '@/lib/format/date';
import { parseReportFilters } from '@/lib/reports/filters';
import { resolveReportScope } from '@/lib/reports/scope';
import { uuidSchema } from '@/lib/validation/workspaces';
import { getMyPreferences } from '@/server/queries/expenses';
import { listReportWorkspaces, loadReport } from '@/server/queries/reports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Large PDF exports take a while to lay out.
export const maxDuration = 60;

const FORMATS = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

const plain = (status: number, message: string) =>
  new NextResponse(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/**
 * GET /api/reports/export?format=pdf|xlsx&workspace=<id>&type=…&range=…
 * Same filters as the report pages; without `workspace` it exports the cross-workspace report.
 * Access is enforced by the report RPCs (view_reports) — the checks here only produce clean errors.
 */
export async function GET(request: NextRequest) {
  const userId = await getCurrentUserId();
  if (!userId) return plain(401, 'Sign in to export reports.');

  const params = Object.fromEntries(request.nextUrl.searchParams);
  const format = params.format;
  if (format !== 'pdf' && format !== 'xlsx') return plain(400, 'Choose PDF or Excel.');

  const [prefs, workspaces] = await Promise.all([getMyPreferences(), listReportWorkspaces()]);
  const today = todayIn(prefs.timeZone);

  const workspaceId = params.workspace;
  if (workspaceId !== undefined && !uuidSchema.safeParse(workspaceId).success) {
    return plain(404, 'Workspace not found.');
  }
  const resolved = resolveReportScope(workspaces, {
    workspaceId: workspaceId ?? null,
    currency: parseReportFilters(params, { today, scope: 'all' }).currency,
    preferredCurrency: prefs.currency,
  });
  switch (resolved.status) {
    case 'not-found':
      return plain(404, 'Workspace not found.');
    case 'denied':
      return plain(403, 'You do not have access to reports in this workspace.');
    case 'empty':
      return plain(404, 'There are no workspaces to report on.');
  }
  const { scope } = resolved;

  const filters = parseReportFilters(params, { today, scope: scope.kind });
  const { document } = await loadReport(scope, filters, format, prefs);
  const body = format === 'pdf' ? await renderReportPdf(document) : await renderReportXlsx(document);

  const scopeName =
    scope.kind === 'workspace'
      ? slug(scope.workspace.name) || 'workspace'
      : `all-${scope.currency.toLowerCase()}`;
  const filename = `splitmate-${scopeName}-${filters.type}-${filters.from}-to-${filters.to}.${format}`;
  return new NextResponse(body as BodyInit, {
    headers: {
      'Content-Type': FORMATS[format],
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(body.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
