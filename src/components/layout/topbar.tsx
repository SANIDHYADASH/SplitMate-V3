'use client';

import { useState } from 'react';
import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Logo } from '@/components/brand/logo';
import { NotificationBell } from '@/components/features/notifications/notification-bell';
import { GlobalSearch } from '@/components/features/search/global-search';
import { SidebarNav } from './app-sidebar';
import { ThemeToggle } from './theme-toggle';
import { UserMenu, type UserMenuUser } from './user-menu';
import { WorkspaceSwitcher, type SwitcherWorkspace } from './workspace-switcher';

export function Topbar({ user, workspaces }: { user: UserMenuUser; workspaces: SwitcherWorkspace[] }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur-md supports-[backdrop-filter]:bg-background/70 sm:h-16 sm:gap-3 sm:px-6 lg:px-10">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
            <Menu className="size-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="scrollbar-thin w-72 gap-0 overflow-y-auto bg-sidebar p-3">
          <SheetHeader className="p-0 px-2.5 pt-1 pb-5">
            <SheetTitle asChild>
              <div>
                <Logo href="/dashboard" />
              </div>
            </SheetTitle>
          </SheetHeader>
          <SidebarNav workspaces={workspaces} onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <Logo href="/dashboard" className="lg:hidden [&>span]:hidden sm:[&>span]:inline" />
      <WorkspaceSwitcher workspaces={workspaces} />
      <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
        <GlobalSearch />
        <NotificationBell />
        <ThemeToggle className="hidden sm:inline-flex" />
        <UserMenu user={user} />
      </div>
    </header>
  );
}
