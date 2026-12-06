'use client';

import { useRouter } from 'next/navigation';
import { Check, Clock, Mail, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { WorkspaceAvatar } from '@/components/shared/workspace-avatar';
import { useServerAction } from '@/hooks/use-server-action';
import { relativeTime } from '@/lib/format/date';
import { ROLE_LABELS } from '@/lib/permissions';
import { cancelJoinRequestAction, respondInvitationAction } from '@/server/actions/members';
import type { MyInvitation } from '@/server/queries/workspaces';

export function MyInvitations({ invitations }: { invitations: MyInvitation[] }) {
  const invites = invitations.filter((i) => i.kind === 'email_invite');
  const requests = invitations.filter((i) => i.kind === 'join_request');
  if (invitations.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Pending</CardTitle>
        <CardDescription>Invitations you received and requests you sent.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        {invites.map((i) => (
          <InvitationRow key={i.id} invitation={i} />
        ))}
        {requests.map((i) => (
          <RequestRow key={i.id} invitation={i} />
        ))}
      </CardContent>
    </Card>
  );
}

function InvitationRow({ invitation: i }: { invitation: MyInvitation }) {
  const router = useRouter();
  const { pending, run } = useServerAction();
  return (
    <div className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <WorkspaceAvatar name={i.workspaceName} emoji={i.workspaceIconEmoji} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          <Mail className="mr-1 inline size-3.5 text-muted-foreground" />
          {i.workspaceName}
        </p>
        <p className="text-xs text-muted-foreground">
          {i.invitedByName ? `${i.invitedByName} invited you` : 'You were invited'} as{' '}
          <Badge variant="outline" className="px-1 py-0 text-[10px]">
            {ROLE_LABELS[i.role]}
          </Badge>{' '}
          · expires {relativeTime(i.expiresAt)}
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run(() => respondInvitationAction(i.id, false))}
        >
          <X className="size-4" /> Decline
        </Button>
        <Button
          size="sm"
          disabled={pending}
          onClick={async () => {
            const result = await run(() => respondInvitationAction(i.id, true));
            if (result.ok) router.push(`/w/${result.data.workspaceId}`);
          }}
        >
          <Check className="size-4" /> Accept
        </Button>
      </div>
    </div>
  );
}

function RequestRow({ invitation: i }: { invitation: MyInvitation }) {
  const { pending, run } = useServerAction();
  return (
    <div className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <WorkspaceAvatar name={i.workspaceName} emoji={i.workspaceIconEmoji} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{i.workspaceName}</p>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="size-3.5" /> Join request sent {relativeTime(i.createdAt)} · waiting for approval
        </p>
      </div>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => run(() => cancelJoinRequestAction(i.id))}
      >
        Cancel request
      </Button>
    </div>
  );
}
