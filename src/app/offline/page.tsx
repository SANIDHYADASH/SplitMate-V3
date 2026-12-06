import type { Metadata } from 'next';
import { WifiOff } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';
import { ReloadButton } from './reload-button';

export const metadata: Metadata = { title: 'Offline' };
export const dynamic = 'force-static';

export default function OfflinePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-background px-6 text-center">
      <LogoMark className="size-12" />
      <div className="space-y-2">
        <h1 className="flex items-center justify-center gap-2 text-2xl font-semibold tracking-tight">
          <WifiOff className="size-6 text-muted-foreground" aria-hidden /> You’re offline
        </h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          SplitMate needs a connection to load your workspaces. Your data is safe – reconnect and try again.
        </p>
      </div>
      <ReloadButton />
    </main>
  );
}
