import {
  Bell,
  Contact,
  FolderKanban,
  HandCoins,
  KeyRound,
  LayoutDashboard,
  ReceiptText,
  Settings,
  Shapes,
  Target,
  Users,
  type LucideIcon,
} from 'lucide-react';

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const primaryNav: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/workspaces', label: 'Workspaces', icon: FolderKanban },
];

/** Reports follows these, with its own submenu (see `ReportsNav`). */
export const planningNav: NavItem[] = [{ href: '/budgets', label: 'Budgets', icon: Target }];

export const accountNav: NavItem[] = [
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/settings', label: 'Settings', icon: Settings },
];

/** Bottom tab bar on phones. The expenses tab appears while a workspace is open. */
export function mobileNav(currentWorkspaceId: string | undefined): NavItem[] {
  return [
    { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
    { href: '/workspaces', label: 'Workspaces', icon: FolderKanban },
    ...(currentWorkspaceId
      ? [{ href: `/w/${currentWorkspaceId}/expenses`, label: 'Expenses', icon: ReceiptText }]
      : []),
    { href: '/join', label: 'Join', icon: KeyRound },
  ];
}

export function currentWorkspaceId(pathname: string): string | undefined {
  return /^\/w\/([^/]+)/.exec(pathname)?.[1];
}

export type WorkspaceSection = NavItem & { exact?: boolean };

/** Sections of a workspace: tabs on wider screens, a dropdown on phones and a sidebar submenu. */
export function workspaceSections(workspaceId: string): WorkspaceSection[] {
  const base = `/w/${workspaceId}`;
  return [
    { href: base, label: 'Overview', icon: LayoutDashboard, exact: true },
    { href: `${base}/expenses`, label: 'Expenses', icon: ReceiptText },
    { href: `${base}/settlements`, label: 'Settle up', icon: HandCoins },
    { href: `${base}/budgets`, label: 'Budgets', icon: Target },
    { href: `${base}/members`, label: 'Members', icon: Users },
    { href: `${base}/participants`, label: 'Participants', icon: Contact },
    { href: `${base}/categories`, label: 'Categories', icon: Shapes },
    { href: `${base}/settings`, label: 'Settings', icon: Settings },
  ];
}

export function isSectionActive(pathname: string, section: WorkspaceSection): boolean {
  return section.exact ? pathname === section.href : isActive(pathname, section.href);
}

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
