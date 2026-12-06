'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  BUCKET_LABELS,
  BUCKETS,
  RANGE_LABELS,
  RANGE_PRESETS,
  reportFiltersToParams,
  supportsFilter,
  type ReportFilters,
  type ReportScopeKind,
} from '@/lib/reports/filters';

type Option = { id: string; name: string };
const ALL = '__all';
const AUTO = 'auto';

/** Bucketed reports let the user pick the grouping. */
const GROUPED = new Set(['overview', 'trend']);

export function ReportFiltersBar({
  basePath,
  filters,
  scope,
  categories = [],
  people = [],
  paymentMethods,
  currencies = [],
}: {
  basePath: string;
  filters: ReportFilters;
  scope: ReportScopeKind;
  categories?: Option[];
  people?: Option[];
  paymentMethods: Option[];
  /** Cross-workspace reports: currencies the user has workspaces in (amounts are never converted). */
  currencies?: Array<{ code: string; workspaceCount: number }>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const current = reportFiltersToParams(filters, { type: false });
  const allows = (f: 'range' | 'category' | 'person' | 'method') => supportsFilter(filters.type, scope, f);

  const apply = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams(current);
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    startTransition(() => router.replace(`${basePath}?${params.toString()}`, { scroll: false }));
  };

  const select = (key: string, value: string | null, placeholder: string, options: Option[]) => (
    <Select value={value ?? ALL} onValueChange={(v) => apply({ [key]: v === ALL ? null : v })}>
      <SelectTrigger className="w-full sm:w-48" aria-label={placeholder}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{placeholder}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const hasControls =
    allows('range') || allows('category') || allows('person') || allows('method') || currencies.length > 1;
  if (!hasControls) return null;

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Report filters">
      {currencies.length > 1 && (
        <Select value={filters.currency ?? currencies[0]!.code} onValueChange={(v) => apply({ currency: v })}>
          <SelectTrigger className="w-full sm:w-44" aria-label="Currency">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {currencies.map((c) => (
              <SelectItem key={c.code} value={c.code}>
                {c.code} · {c.workspaceCount} {c.workspaceCount === 1 ? 'workspace' : 'workspaces'}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {allows('range') && (
        <Select
          value={filters.range}
          onValueChange={(v) =>
            apply(
              v === 'custom'
                ? { range: v, from: filters.from, to: filters.to }
                : { range: v === 'this-month' ? null : v, from: null, to: null },
            )
          }
        >
          <SelectTrigger className="w-full sm:w-44" aria-label="Date range">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RANGE_PRESETS.map((r) => (
              <SelectItem key={r} value={r}>
                {RANGE_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {allows('range') && filters.range === 'custom' && (
        <form
          key={`${filters.from}:${filters.to}`}
          className="flex w-full flex-wrap items-center gap-2 sm:w-auto"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            apply({
              range: 'custom',
              from: String(data.get('from') ?? ''),
              to: String(data.get('to') ?? ''),
            });
          }}
        >
          <Label htmlFor="report-from" className="sr-only">
            From
          </Label>
          <Input
            id="report-from"
            name="from"
            type="date"
            required
            defaultValue={filters.from}
            className="w-auto flex-1 sm:w-40"
          />
          <span className="text-sm text-muted-foreground">to</span>
          <Label htmlFor="report-to" className="sr-only">
            To
          </Label>
          <Input
            id="report-to"
            name="to"
            type="date"
            required
            defaultValue={filters.to}
            className="w-auto flex-1 sm:w-40"
          />
          <Button type="submit" variant="secondary" disabled={pending}>
            Apply
          </Button>
        </form>
      )}

      {GROUPED.has(filters.type) && (
        <Select value={filters.group} onValueChange={(v) => apply({ group: v === AUTO ? null : v })}>
          <SelectTrigger className="w-full sm:w-40" aria-label="Group by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={AUTO}>Group: automatic</SelectItem>
            {BUCKETS.map((b) => (
              <SelectItem key={b} value={b}>
                Group by {BUCKET_LABELS[b].toLowerCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {allows('category') && select('category', filters.category, 'All categories', categories)}
      {allows('person') && select('person', filters.person, 'Anyone involved', people)}
      {allows('method') && select('method', filters.method, 'Any payment method', paymentMethods)}

      {pending && (
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Updating report" />
      )}
    </div>
  );
}
