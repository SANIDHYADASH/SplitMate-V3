'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronsUpDown, Globe, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { TimeZoneOption } from '@/lib/format/time-zones';
import { cn } from '@/lib/utils';

const MAX_SHOWN = 80;

/** Searchable list of IANA time zones ("kolkata", "+05:30", "new york"). */
export function TimeZonePicker({
  id,
  value,
  options,
  onChange,
  invalid,
}: {
  id?: string;
  value: string;
  options: TimeZoneOption[];
  onChange: (value: string) => void;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const selected = options.find((o) => o.value === value);

  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase().replaceAll(' ', '_');
    const matches = needle
      ? options.filter(
          (o) => o.value.toLowerCase().includes(needle) || o.offset.toLowerCase().includes(needle),
        )
      : options;
    return matches.slice(0, MAX_SHOWN);
  }, [filter, options]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setFilter('');
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid}
          className="w-full justify-between font-normal sm:w-80"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Globe className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{selected?.label ?? value}</span>
            {selected?.offset && (
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{selected.offset}</span>
            )}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-72 p-0">
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <input
            autoFocus
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search city or offset…"
            aria-label="Search time zones"
            className="h-10 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <ul className="scrollbar-thin max-h-72 overflow-y-auto p-1" role="listbox" aria-label="Time zones">
          {shown.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">No match</li>
          )}
          {shown.map((o) => (
            <li key={o.value} role="option" aria-selected={o.value === value}>
              <button
                type="button"
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                  setFilter('');
                }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent',
                  o.value === value && 'font-medium text-primary',
                )}
              >
                <Check className={cn('size-4 shrink-0', o.value === value ? 'opacity-100' : 'opacity-0')} />
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{o.offset}</span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
