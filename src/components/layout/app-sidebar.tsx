'use client';

import { Suspense, useId, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { LayoutGroup, motion } from 'motion/react';
import { ChevronDown, PieChart, Plus, type LucideIcon } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { WorkspaceAvatar } from '@/components/shared/workspace-avatar';
import { REPORT_ICONS } from '@/components/features/reports/report-icons';
import { unreadLabel } from '@/components/features/notifications/notification-bell';
import { useNotifications } from '@/components/features/notifications/notifications-provider';
import { REPORT_META, REPORT_TYPES } from '@/lib/reports/filters';
import { cn } from '@/lib/utils';
import {
  accountNav,
  currentWorkspaceId,
  isActive,
  isSectionActive,
  planningNav,
  primaryNav,
  workspaceSections,
  type NavItem,
} from './nav-config';
import type { SwitcherWorkspace } from './workspace-switcher';

const MAX_SIDEBAR_WORKSPACES = 6;

const itemClass =
  'group relative flex h-10 items-center gap-2.5 rounded-xl px-1.5 text-sm font-medium transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring';
const activeClass = 'isolate font-semibold text-sidebar-accent-foreground';
const idleClass =
  'text-sidebar-foreground hover:bg-sidebar-foreground/[0.05] hover:text-sidebar-accent-foreground dark:hover:bg-white/[0.04]';

/** Highlight behind the active item; slides between items as the route changes. */
function ActivePill() {
  return (
    <motion.span
      layoutId="sidebar-active"
      aria-hidden
      className="absolute inset-0 -z-10 rounded-xl bg-sidebar-accent shadow-elev-2 ring-1 ring-sidebar-border dark:bg-primary/15 dark:ring-primary/25"
      transition={{ type: 'spring', stiffness: 520, damping: 40 }}
    >
      <span className="absolute inset-y-2.5 -left-3 w-1 rounded-r-full bg-linear-to-b from-primary to-chart-5" />
    </motion.span>
  );
}

/** Rounded icon tile: tinted when idle, brand gradient when active. */
function IconTile({ icon: Icon, active }: { icon: LucideIcon; active: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-lg transition-all duration-200',
        active
          ? 'bg-linear-to-br from-primary to-chart-5 text-white shadow-[0_4px_12px_-4px_var(--primary)]'
          : 'bg-sidebar-foreground/[0.06] text-sidebar-foreground group-hover:scale-105 group-hover:bg-primary/12 group-hover:text-primary dark:bg-white/[0.06]',
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}

function NavLink({
  item,
  active,
  badge,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  badge?: string;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(itemClass, active ? activeClass : idleClass)}
    >
      {active && <ActivePill />}
      <IconTile icon={Icon} active={active} />
      <span className="flex-1 truncate">{item.label}</span>
      {badge && (
        <span className="mr-1 min-w-5 rounded-full bg-linear-to-r from-primary to-chart-5 px-1.5 py-px text-center text-[11px] font-semibold text-white tabular-nums">
          {badge}
        </span>
      )}
    </Link>
  );
}

function Section({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      {label && (
        <p className="eyebrow flex items-center gap-2 px-2 pb-1 text-sidebar-foreground/75">
          {label}
          <span aria-hidden className="h-px flex-1 bg-linear-to-r from-sidebar-border to-transparent" />
        </p>
      )}
      {children}
    </div>
  );
}

const subListClass =
  'relative mt-1 ml-5 space-y-0.5 pl-2.5 before:absolute before:inset-y-1 before:left-0 before:w-px before:bg-linear-to-b before:from-primary/40 before:via-sidebar-border before:to-transparent motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1';

function SubNavLink({
  href,
  label,
  icon: Icon,
  active,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(itemClass, 'h-8 gap-2.5 rounded-lg px-2 text-[13px]', active ? activeClass : idleClass)}
    >
      {active && <ActivePill />}
      <Icon
        className={cn(
          'size-4 transition-colors',
          active ? 'text-primary' : 'text-sidebar-foreground/80 group-hover:text-primary',
        )}
        aria-hidden
      />
      <span className="truncate">{label}</span>
    </Link>
  );
}

/** Params a report link keeps: the selected workspace, currency and date range. */
const CARRIED = ['workspace', 'currency', 'range', 'from', 'to'] as const;

/** Reports with one entry per report type; expanded while a report is open. */
function ReportsNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const onReports = pathname === '/reports' || pathname.startsWith('/reports/');
  const [toggled, setToggled] = useState<boolean | null>(null);
  const expanded = toggled ?? onReports;
  const current = onReports ? pathname.split('/')[2] : undefined;

  const params = new URLSearchParams();
  if (onReports) {
    for (const key of CARRIED) {
      const value = search.get(key);
      if (value) params.set(key, value);
    }
  } else {
    // Inside a workspace, its reports are the natural starting point.
    const workspaceId = currentWorkspaceId(pathname);
    if (workspaceId) params.set('workspace', workspaceId);
  }
  const query = params.toString();
  const types = REPORT_TYPES.filter((t) => !(params.has('workspace') && t === 'workspaces'));

  return (
    <div>
      <div className="flex items-center">
        <Link
          href={`/reports/overview${query ? `?${query}` : ''}`}
          onClick={onNavigate}
          className={cn(
            itemClass,
            'flex-1',
            onReports ? 'font-semibold text-sidebar-accent-foreground' : idleClass,
          )}
        >
          <IconTile icon={PieChart} active={onReports} />
          Reports
        </Link>
        <button
          type="button"
          onClick={() => setToggled(!expanded)}
          aria-expanded={expanded}
          aria-controls="sidebar-reports"
          aria-label={expanded ? 'Collapse reports' : 'Expand reports'}
          className="flex size-9 items-center justify-center rounded-lg text-sidebar-foreground/70 transition-colors outline-none hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <ChevronDown
            className={cn('size-4 transition-transform duration-300', expanded ? 'rotate-0' : '-rotate-90')}
          />
        </button>
      </div>
      {expanded && (
        <ul id="sidebar-reports" className={subListClass}>
          {types.map((type) => (
            <li key={type}>
              <SubNavLink
                href={`/reports/${type}${query ? `?${query}` : ''}`}
                label={REPORT_META[type].title}
                icon={REPORT_ICONS[type]}
                active={current === type}
                onNavigate={onNavigate}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SidebarNav({
  workspaces,
  onNavigate,
}: {
  workspaces: SwitcherWorkspace[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const currentId = currentWorkspaceId(pathname);
  const shown = workspaces.slice(0, MAX_SIDEBAR_WORKSPACES);
  const open = workspaces.find((w) => w.id === currentId);
  if (open && !shown.includes(open)) shown.push(open);
  // Desktop and the mobile sheet each mount a nav; keep their pills apart.
  const groupId = useId();
  const { unread } = useNotifications();

  return (
    <LayoutGroup id={groupId}>
      <nav className="flex flex-1 flex-col gap-6" aria-label="Main">
        <Section>
          {primaryNav.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              active={isActive(pathname, item.href)}
              onNavigate={onNavigate}
            />
          ))}
        </Section>

        <Section label="Your workspaces">
          {shown.map((w) => {
            const active = w.id === currentId;
            return (
              <div key={w.id}>
                <Link
                  href={`/w/${w.id}`}
                  onClick={onNavigate}
                  className={cn(
                    itemClass,
                    active ? 'font-semibold text-sidebar-accent-foreground' : idleClass,
                  )}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center">
                    <WorkspaceAvatar
                      name={w.name}
                      emoji={w.iconEmoji}
                      imageUrl={w.iconUrl}
                      size="xs"
                      className={cn(
                        'transition-transform duration-200 group-hover:scale-110',
                        active && 'ring-2 ring-primary/40 ring-offset-1 ring-offset-sidebar',
                      )}
                    />
                  </span>
                  <span className="truncate">{w.name}</span>
                </Link>
                {active && (
                  <ul className={subListClass} aria-label={`${w.name} sections`}>
                    {workspaceSections(w.id).map((s) => (
                      <li key={s.href}>
                        <SubNavLink
                          href={s.href}
                          label={s.label}
                          icon={s.icon}
                          active={isSectionActive(pathname, s)}
                          onNavigate={onNavigate}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          {workspaces.length > MAX_SIDEBAR_WORKSPACES && (
            <Link
              href="/workspaces"
              onClick={onNavigate}
              className={cn(itemClass, 'text-sidebar-foreground/75 hover:text-primary')}
            >
              <span className="w-7" />
              View all {workspaces.length}
            </Link>
          )}
          <Link
            href="/workspaces/new"
            onClick={onNavigate}
            className={cn(itemClass, 'text-sidebar-foreground/75 hover:bg-primary/[0.06] hover:text-primary')}
          >
            <span className="flex size-7 items-center justify-center rounded-lg border border-dashed border-sidebar-foreground/30 transition-colors group-hover:border-primary/50">
              <Plus className="size-3.5" />
            </span>
            New workspace
          </Link>
        </Section>

        <Section label="Planning">
          {planningNav.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              active={isActive(pathname, item.href)}
              onNavigate={onNavigate}
            />
          ))}
          <Suspense
            fallback={
              <NavLink
                item={{ href: '/reports/overview', label: 'Reports', icon: PieChart }}
                active={false}
              />
            }
          >
            <ReportsNav onNavigate={onNavigate} />
          </Suspense>
        </Section>

        <div className="mt-auto border-t border-sidebar-border pt-4">
          <Section>
            {accountNav.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                active={isActive(pathname, item.href)}
                badge={item.href === '/notifications' && unread > 0 ? unreadLabel(unread) : undefined}
                onNavigate={onNavigate}
              />
            ))}
          </Section>
        </div>
      </nav>
    </LayoutGroup>
  );
}

export function AppSidebar({ workspaces }: { workspaces: SwitcherWorkspace[] }) {
  return (
    <aside className="scrollbar-thin sticky top-0 isolate hidden h-dvh w-64 shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r border-sidebar-border bg-sidebar bg-linear-to-b from-primary/[0.06] via-transparent to-chart-5/[0.05] px-3 py-4 lg:flex">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-20 -left-16 -z-10 size-56 rounded-full bg-primary/10 blur-3xl dark:bg-primary/15"
      />
      <div className="flex h-10 items-center px-2">
        <Logo href="/dashboard" />
      </div>
      <div className="mt-6 flex flex-1 flex-col">
        <SidebarNav workspaces={workspaces} />
      </div>
    </aside>
  );
}
