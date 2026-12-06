'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { REPORT_ICONS } from '@/components/features/reports/report-icons';
import { REPORT_META, type ReportType } from '@/lib/reports/filters';

const ALL = '__all';

/**
 * Switches between one workspace and all workspaces. The date range carries over (`carry`); filters that
 * belong to the old scope are dropped. A single workspace has no "Workspaces" report, so that goes to Overview.
 */
export function ReportWorkspaceSelect({
  type,
  value,
  workspaces,
  carry,
}: {
  type: ReportType;
  value: string | null;
  workspaces: Array<{ id: string; name: string; archived: boolean }>;
  carry: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const active = workspaces.filter((w) => !w.archived);
  const archived = workspaces.filter((w) => w.archived);

  const go = (next: string) => {
    const params = new URLSearchParams(carry);
    const id = next === ALL ? null : next;
    if (id) params.set('workspace', id);
    const target = id && type === 'workspaces' ? 'overview' : type;
    startTransition(() => router.push(`/reports/${target}?${params.toString()}`, { scroll: false }));
  };

  return (
    <div className="flex items-center gap-2">
      <Select value={value ?? ALL} onValueChange={go}>
        <SelectTrigger size="sm" className="max-w-64 min-w-40 font-medium" aria-label="Workspace">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All workspaces</SelectItem>
          {active.length > 0 && <SelectSeparator />}
          {active.map((w) => (
            <SelectItem key={w.id} value={w.id}>
              {w.name}
            </SelectItem>
          ))}
          {archived.length > 0 && (
            <>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel>Archived</SelectLabel>
                {archived.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </>
          )}
        </SelectContent>
      </Select>
      {pending && (
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading report" />
      )}
    </div>
  );
}

/** Report switcher for small screens, where the sidebar submenu is tucked away. */
export function ReportTypeSelect({
  value,
  types,
  query,
}: {
  value: ReportType;
  types: ReportType[];
  /** Scope and range params kept when switching. */
  query: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex items-center gap-2 lg:hidden">
      <Select
        value={value}
        onValueChange={(t) => startTransition(() => router.push(`/reports/${t}?${query}`, { scroll: false }))}
      >
        <SelectTrigger className="w-full sm:w-56" aria-label="Report">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {types.map((t) => {
            const Icon = REPORT_ICONS[t];
            return (
              <SelectItem key={t} value={t}>
                <Icon className="size-4" aria-hidden />
                {REPORT_META[t].title}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      {pending && (
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading report" />
      )}
    </div>
  );
}

/** One export button; the menu offers each format as a plain download link. */
export function ReportExportMenu({ href }: { href: string }) {
  const url = (format: 'pdf' | 'xlsx') => `${href}${href.includes('?') ? '&' : '?'}format=${format}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Export report" title="Export report">
          <Download className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Export this report</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href={url('pdf')} download>
            <FileText className="size-4" /> Download PDF
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={url('xlsx')} download>
            <FileSpreadsheet className="size-4" /> Download Excel
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
