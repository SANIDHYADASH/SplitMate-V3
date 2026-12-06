import type { Metadata } from 'next';
import { InviteDialog } from '@/components/features/workspaces/invite-dialog';
import { JoinCodeCard } from '@/components/features/workspaces/join-code-card';
import { MembersList } from '@/components/features/workspaces/members-list';
import { PendingInvitations } from '@/components/features/workspaces/pending-invitations';
import { getWorkspaceContext, listMembers, listWorkspaceInvitations } from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Members' };

export default async function MembersPage({ params }: PageProps<'/w/[workspaceId]/members'>) {
  const { workspaceId } = await params;
  const ctxPromise = getWorkspaceContext(workspaceId);
  const [ctx, members, invitations] = await Promise.all([
    ctxPromise,
    listMembers(workspaceId),
    // RLS only exposes a workspace's invitations to its owner and admins.
    ctxPromise.then((c) => (c.role !== 'member' ? listWorkspaceInvitations(workspaceId) : [])),
  ]);
  const isAdmin = ctx.role !== 'member';
  const { workspace, can } = ctx;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <section className="space-y-4" aria-labelledby="members-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="members-heading" className="text-xl font-semibold tracking-tight">
            Members <span className="tabular font-normal text-muted-foreground">({members.length})</span>
          </h2>
          {can.manage_members && <InviteDialog workspaceId={workspace.id} canInviteAdmins={can.owner} />}
        </div>
        <MembersList
          workspaceId={workspace.id}
          members={members}
          viewer={{ userId: ctx.userId, isOwner: can.owner, canManageMembers: can.manage_members }}
        />
      </section>
      <div className="space-y-6">
        <JoinCodeCard
          workspaceId={workspace.id}
          workspaceName={workspace.name}
          code={workspace.join_code}
          enabled={workspace.join_enabled}
          requiresApproval={workspace.join_requires_approval}
          canManage={can.manage_members}
          archived={ctx.archived}
        />
        {isAdmin && <PendingInvitations invitations={invitations} canManage={can.manage_members} />}
      </div>
    </div>
  );
}
