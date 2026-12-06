import { redirect } from 'next/navigation';
import { isReportType } from '@/lib/reports/filters';

/** Old `/reports?type=…` links: the report type is now part of the path. */
export default async function ReportsPage({ searchParams }: PageProps<'/reports'>) {
  const params = new URLSearchParams();
  let type = 'overview';
  for (const [key, value] of Object.entries(await searchParams)) {
    const v = Array.isArray(value) ? value[0] : value;
    if (v === undefined) continue;
    if (key === 'type') {
      if (isReportType(v)) type = v;
    } else params.set(key, v);
  }
  redirect(`/reports/${type}?${params.toString()}`);
}
