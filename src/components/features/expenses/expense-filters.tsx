'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { minorToInput } from '@/lib/domain/money';
import {
  EXPENSE_SORT_LABELS,
  EXPENSE_SORTS,
  expenseFiltersToParams,
  type ExpenseFilters,
} from '@/lib/validation/expenses';

type Option = { id: string; name: string };
const ALL = '__all';
const TYPE_OPTIONS: Option[] = [
  { id: 'expense', name: 'Expenses only' },
  { id: 'income', name: 'Income only' },
];

export function ExpenseFiltersBar({
  basePath,
  filters,
  categories,
  people,
  paymentMethods,
}: {
  basePath: string;
  filters: ExpenseFilters;
  categories: Option[];
  people: Option[];
  paymentMethods: Option[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const advancedCount = [
    filters.type,
    filters.category,
    filters.person,
    filters.method,
    filters.from,
    filters.to,
    filters.min,
    filters.max,
  ].filter((v) => v !== null).length;
  const [open, setOpen] = useState(advancedCount > 0);
  const current = expenseFiltersToParams(filters);
  const anyFilter = current.size > 0;

  const apply = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams(current);
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const query = params.toString();
    startTransition(() => router.replace(query ? `${basePath}?${query}` : basePath, { scroll: false }));
  };

  const select = (key: string, value: string | null, placeholder: string, options: Option[]) => (
    <Select value={value ?? ALL} onValueChange={(v) => apply({ [key]: v === ALL ? null : v })}>
      <SelectTrigger className="w-full" aria-label={placeholder}>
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

  return (
    <div className="space-y-3">
      <form
        key={current.toString()}
        className="flex flex-wrap items-center gap-2"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const patch: Record<string, string | null> = {};
          // Advanced inputs only exist while the panel is open; a closed panel keeps their current values.
          for (const key of ['q', 'from', 'to', 'min', 'max']) {
            if (data.has(key)) patch[key] = String(data.get(key) ?? '').trim() || null;
          }
          apply(patch);
        }}
      >
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            name="q"
            type="search"
            defaultValue={filters.q}
            placeholder="Search title, description, notes"
            aria-label="Search expenses"
            className="pl-9"
            maxLength={100}
          />
        </div>
        <Select value={filters.sort} onValueChange={(v) => apply({ sort: v === 'date_desc' ? null : v })}>
          <SelectTrigger className="w-44" aria-label="Sort">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EXPENSE_SORTS.map((s) => (
              <SelectItem key={s} value={s}>
                {EXPENSE_SORT_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <SlidersHorizontal className="size-4" /> Filters{advancedCount > 0 ? ` (${advancedCount})` : ''}
        </Button>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" />} Search
        </Button>

        {open && (
          <div className="grid w-full gap-3 rounded-lg border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4">
            {select('type', filters.type, 'Expenses and income', TYPE_OPTIONS)}
            {select('category', filters.category, 'All categories', categories)}
            {select('person', filters.person, 'Anyone involved', people)}
            {select('method', filters.method, 'Any payment method', paymentMethods)}
            <div className="flex items-center gap-2">
              <Input
                name="min"
                inputMode="decimal"
                placeholder="Min amount"
                aria-label="Minimum amount"
                defaultValue={filters.min !== null ? minorToInput(filters.min) : ''}
              />
              <Input
                name="max"
                inputMode="decimal"
                placeholder="Max amount"
                aria-label="Maximum amount"
                defaultValue={filters.max !== null ? minorToInput(filters.max) : ''}
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2">
              <Label htmlFor="expense-from" className="shrink-0 text-xs text-muted-foreground">
                From
              </Label>
              <Input id="expense-from" name="from" type="date" defaultValue={filters.from ?? ''} />
              <Label htmlFor="expense-to" className="shrink-0 text-xs text-muted-foreground">
                To
              </Label>
              <Input id="expense-to" name="to" type="date" defaultValue={filters.to ?? ''} />
            </div>
            <div className="flex items-center justify-between gap-2 sm:col-span-2 lg:justify-end">
              <Button type="submit" size="sm" disabled={pending}>
                Apply
              </Button>
            </div>
          </div>
        )}
      </form>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Switch
            id="show-deleted"
            checked={filters.deleted}
            onCheckedChange={(checked) => apply({ deleted: checked ? '1' : null })}
          />
          <Label htmlFor="show-deleted" className="text-sm font-normal">
            Show deleted expenses
          </Label>
        </div>
        {anyFilter && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => startTransition(() => router.replace(basePath, { scroll: false }))}
          >
            <X className="size-4" /> Clear all
          </Button>
        )}
      </div>
    </div>
  );
}
