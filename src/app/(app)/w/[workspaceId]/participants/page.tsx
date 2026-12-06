import type { Metadata } from 'next';
import { ParticipantsManager } from '@/components/features/workspaces/participants-manager';
import { getWorkspaceContext, listMembers, listParticipants } from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Participants' };

export default async function ParticipantsPage({ params }: PageProps<'/w/[workspaceId]/participants'>) {
  const { workspaceId } = await params;
  const [ctx, participants, members] = await Promise.all([
    getWorkspaceContext(workspaceId),
    listParticipants(workspaceId),
    listMembers(workspaceId),
  ]);
  const activeMemberIds = new Set(members.map((m) => m.userId));
  const linkTargets = participants
    .filter((p) => p.userId !== null && activeMemberIds.has(p.userId))
    .map((p) => ({ participantId: p.id, name: p.displayName }));

  return (
    <ParticipantsManager
      workspaceId={ctx.workspace.id}
      participants={participants}
      linkTargets={linkTargets}
      viewer={{ userId: ctx.userId, isAdmin: ctx.can.admin, canAddGuests: ctx.can.add_guests }}
    />
  );
}
