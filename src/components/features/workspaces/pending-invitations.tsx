'use client';

import { Check, Clock, Mail, UserPlus, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useServerAction } from '@/hooks/use-server-action';
import { relativeTime } from '@/lib/format/date';
import { ROLE_LABELS } from '@/lib/permissions';
import { respondJoinRequestAction, revokeInvitationAction } from '@/server/actions/members';
import type { PendingInvitation } from '@/server/queries/workspaces';

export function PendingInvitations({
  invitations,
  canManage,
}: {
  invitations: PendingInvitation[];
  canManage: boolean;
}) {
  const requests = invitations.filter((i) => i.kind === 'join_request');
  const invites = invitations.filter((i) => i.kind === 'email_invite');

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserPlus className="size-4" /> Join requests
            {requests.length > 0 && <Badge>{requests.length}</Badge>}
          </CardTitle>
          {!canManage && requests.length > 0 && (
            <CardDescription>The owner has not allowed admins to manage members.</CardDescription>
          )}
        </CardHeader>
        <CardContent>
          {requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending requests.</p>
          ) : (
            <ul className="divide-y">
              {requests.map((r) => (
                <RequestRow key={r.id} request={r} canManage={canManage} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="size-4" /> Email invitations
          </CardTitle>
        </CardHeader>
        <CardContent>
          {invites.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending invitations.</p>
          ) : (
            <ul className="divide-y">
              {invites.map((i) => (
                <InviteRow key={i.id} invite={i} canManage={canManage} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function RequestRow({ request: r, canManage }: { request: PendingInvitation; canManage: boolean }) {
  const { pending, run } = useServerAction();
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{r.requester?.fullName ?? 'Unknown user'}</p>
        <p className="truncate text-xs text-muted-foreground">
          {r.requester?.email} · {relativeTime(r.createdAt)}
        </p>
      </div>
      {canManage && (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => run(() => respondJoinRequestAction(r.id, false))}
          >
            <X className="size-4" /> Decline
          </Button>
          <Button
            size="sm"
            disabled={pending}
            onClick={() => run(() => respondJoinRequestAction(r.id, true))}
          >
            <Check className="size-4" /> Approve
          </Button>
        </div>
      )}
    </li>
  );
}

function InviteRow({ invite: i, canManage }: { invite: PendingInvitation; canManage: boolean }) {
  const { pending, run } = useServerAction();
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{i.email}</p>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Badge variant="outline" className="px-1 py-0 text-[10px]">
            {ROLE_LABELS[i.role]}
          </Badge>
          <Clock className="ml-1 size-3" /> expires {relativeTime(i.expiresAt)}
        </p>
      </div>
      {canManage && (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run(() => revokeInvitationAction(i.id))}
        >
          Revoke
        </Button>
      )}
    </li>
  );
}
