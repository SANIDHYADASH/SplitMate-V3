import type { Metadata } from 'next';
import Link from 'next/link';
import { FolderPlus, KeyRound, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared/empty-state';
import { Stagger } from '@/components/shared/motion';
import { PageHeader } from '@/components/shared/page-header';
import { MyInvitations } from '@/components/features/workspaces/my-invitations';
import { WorkspaceCard } from '@/components/features/workspaces/workspace-card';
import { listMyInvitations, listMyWorkspaces } from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Workspaces' };

export default async function WorkspacesPage() {
  const [workspaces, invitations] = await Promise.all([listMyWorkspaces(), listMyInvitations()]);
  const active = workspaces.filter((w) => !w.archivedAt);
  const archived = workspaces.filter((w) => w.archivedAt);

  const actions = (
    <>
      <Button asChild variant="outline">
        <Link href="/join">
          <KeyRound className="size-4" /> Join with code
        </Link>
      </Button>
      <Button asChild>
        <Link href="/workspaces/new">
          <FolderPlus className="size-4" /> New workspace
        </Link>
      </Button>
    </>
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title="Workspaces"
        description="Groups of people you share expenses with."
        actions={actions}
      />
      <MyInvitations invitations={invitations} />
      {active.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No active workspaces"
          description="Create a workspace for a trip, your home or your team – or join one with a code."
          action={actions}
        />
      ) : (
        <Stagger
          as="section"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          itemClassName="min-w-0 *:h-full"
          aria-label="Active workspaces"
        >
          {active.map((w) => (
            <WorkspaceCard key={w.id} workspace={w} />
          ))}
        </Stagger>
      )}
      {archived.length > 0 && (
        <section className="space-y-3" aria-labelledby="archived-heading">
          <h2 id="archived-heading" className="text-sm font-medium text-muted-foreground">
            Archived
          </h2>
          <div className="grid gap-4 opacity-80 sm:grid-cols-2 xl:grid-cols-3">
            {archived.map((w) => (
              <WorkspaceCard key={w.id} workspace={w} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
