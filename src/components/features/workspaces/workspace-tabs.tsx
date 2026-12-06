'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { Check, ChevronsUpDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { isSectionActive, workspaceSections } from '@/components/layout/nav-config';
import { cn } from '@/lib/utils';

/** Workspace sections: a dropdown on phones, underlined tabs from `sm` up. */
export function WorkspaceTabs({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const sections = workspaceSections(workspaceId);
  const current = sections.find((s) => isSectionActive(pathname, s)) ?? sections[0]!;
  const CurrentIcon = current.icon;

  return (
    <>
      <div className="sm:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Workspace section: ${current.label}`}
              className="flex h-12 w-full items-center gap-3 rounded-xl border bg-card px-3 text-left shadow-elev-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-primary/40"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-primary to-chart-5 text-white shadow-[0_4px_12px_-4px_var(--primary)]">
                <CurrentIcon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] leading-4 font-medium text-muted-foreground">Section</span>
                <span className="block truncate text-sm leading-5 font-semibold">{current.label}</span>
              </span>
              <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width)">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Go to</DropdownMenuLabel>
            {sections.map((s) => {
              const Icon = s.icon;
              const active = s === current;
              return (
                <DropdownMenuItem
                  key={s.href}
                  asChild
                  className={cn('h-10 gap-3', active && 'font-semibold')}
                >
                  <Link href={s.href} aria-current={active ? 'page' : undefined}>
                    <Icon className={cn('size-4', active ? 'text-primary' : 'text-muted-foreground')} />
                    <span className="flex-1">{s.label}</span>
                    {active && <Check className="size-4 text-primary" />}
                  </Link>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <nav aria-label="Workspace sections" className="scrollbar-none hidden overflow-x-auto sm:block">
        <ul className="flex min-w-max gap-1 border-b sm:gap-2">
          {sections.map((tab) => {
            const Icon = tab.icon;
            const active = tab === current;
            return (
              <li key={tab.href}>
                <Link
                  href={tab.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'group relative inline-flex h-11 items-center gap-1.5 px-2.5 text-sm font-medium transition-colors outline-none focus-visible:text-foreground',
                    'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:transition-colors',
                    active
                      ? 'text-primary'
                      : 'text-muted-foreground after:bg-transparent hover:text-foreground hover:after:bg-border',
                  )}
                >
                  <Icon
                    className={cn(
                      'size-4 transition-colors',
                      active ? 'text-primary' : 'text-muted-foreground/70 group-hover:text-primary',
                    )}
                    aria-hidden
                  />
                  {tab.label}
                  {active && (
                    <motion.span
                      layoutId="workspace-tab"
                      aria-hidden
                      className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-linear-to-r from-primary to-chart-5"
                      transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                    />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
