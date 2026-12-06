import type { Metadata } from 'next';
import { Archive } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { WorkspaceAvatar } from '@/components/shared/workspace-avatar';
import { AddExpenseAction } from '@/components/features/workspaces/add-expense-action';
import { JoinCodeChip } from '@/components/features/workspaces/join-code-chip';
import { WorkspaceTabs } from '@/components/features/workspaces/workspace-tabs';
import { ROLE_LABELS } from '@/lib/permissions';
import { getWorkspaceContext } from '@/server/queries/workspaces';

export async function generateMetadata({ params }: LayoutProps<'/w/[workspaceId]'>): Promise<Metadata> {
  const { workspaceId } = await params;
  const { workspace } = await getWorkspaceContext(workspaceId);
  return {
    title: { template: `%s · ${workspace.name} · SplitMate`, absolute: `${workspace.name} · SplitMate` },
  };
}

export default async function WorkspaceLayout({ params, children }: LayoutProps<'/w/[workspaceId]'>) {
  const { workspaceId } = await params;
  const { workspace, role, archived, can } = await getWorkspaceContext(workspaceId);

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="space-y-5">
        <div className="relative isolate flex items-center gap-3 overflow-hidden rounded-2xl border bg-linear-to-br from-primary/[0.09] via-card to-chart-2/[0.09] p-4 shadow-elev-1 sm:gap-4 sm:p-5 dark:from-primary/15 dark:to-chart-2/10">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-16 -right-10 -z-10 size-48 rounded-full bg-chart-5/15 blur-3xl"
          />
          <WorkspaceAvatar
            name={workspace.name}
            emoji={workspace.icon_emoji}
            imageUrl={workspace.iconUrl}
            size="lg"
            className="relative size-12 text-2xl shadow-elev-1 ring-1 ring-border sm:size-14 sm:text-3xl"
          />
          <div className="relative min-w-0 flex-1 space-y-1">
            <h1 className="truncate pb-0.5 text-display text-gradient">{workspace.name}</h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
              <Badge variant={role === 'member' ? 'outline' : 'soft'}>{ROLE_LABELS[role]}</Badge>
              {!archived &&
                (workspace.join_enabled ? (
                  <JoinCodeChip code={workspace.join_code} />
                ) : (
                  <span>Joining off</span>
                ))}
            </div>
          </div>
          {can.member && <AddExpenseAction workspaceId={workspace.id} />}
        </div>
        {archived && (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-foreground"
          >
            <Archive className="size-4 shrink-0 text-warning" />
            This workspace is archived. Its history is read-only
            {role === 'owner' ? ' – restore it in Settings' : ''}.
          </div>
        )}
        <WorkspaceTabs workspaceId={workspace.id} />
      </div>
      {children}
    </div>
  );
}
