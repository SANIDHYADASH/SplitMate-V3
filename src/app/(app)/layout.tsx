import { AppSidebar } from '@/components/layout/app-sidebar';
import { Topbar } from '@/components/layout/topbar';
import { MobileBottomNav } from '@/components/layout/mobile-bottom-nav';
import { ThemeSync } from '@/components/layout/theme-toggle';
import { NotificationsProvider } from '@/components/features/notifications/notifications-provider';
import { InstallPrompt } from '@/components/pwa/install-prompt';
import { requireUser } from '@/lib/auth/session';
import { getUnreadNotificationCount } from '@/server/queries/notifications';
import { listMyWorkspaces } from '@/server/queries/workspaces';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [user, workspaces, unread] = await Promise.all([
    requireUser(),
    listMyWorkspaces(),
    getUnreadNotificationCount(),
  ]);
  const switcher = workspaces
    .filter((w) => !w.archivedAt)
    .map((w) => ({ id: w.id, name: w.name, iconEmoji: w.iconEmoji, iconUrl: w.iconUrl }));
  return (
    <NotificationsProvider userId={user.id} initialUnread={unread}>
      <ThemeSync theme={user.theme} />
      <div className="flex min-h-dvh">
        <AppSidebar workspaces={switcher} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar
            user={{ fullName: user.fullName, email: user.email, avatarUrl: user.avatarUrl }}
            workspaces={switcher}
          />
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-8 lg:px-10 lg:pb-12">
            {children}
          </main>
        </div>
        <MobileBottomNav />
      </div>
      <InstallPrompt />
    </NotificationsProvider>
  );
}
