import { redirect } from 'next/navigation';
import { isReportType } from '@/lib/reports/filters';

/** Workspace reports live under `/reports/[type]?workspace=<id>`. */
export default async function WorkspaceReportsPage({
  params,
  searchParams,
}: PageProps<'/w/[workspaceId]/reports'>) {
  const [{ workspaceId }, query] = await Promise.all([params, searchParams]);
  const next = new URLSearchParams();
  let type = 'overview';
  for (const [key, value] of Object.entries(query)) {
    const v = Array.isArray(value) ? value[0] : value;
    if (v === undefined || key === 'workspace') continue;
    if (key === 'type') {
      if (isReportType(v)) type = v;
    } else next.set(key, v);
  }
  next.set('workspace', workspaceId);
  redirect(`/reports/${type}?${next.toString()}`);
}
