'use client';

import { MoreHorizontal, ShieldCheck, ShieldOff, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useServerAction } from '@/hooks/use-server-action';
import { initials } from '@/lib/format/text';
import { ROLE_LABELS } from '@/lib/permissions';
import { removeMemberAction, setMemberRoleAction } from '@/server/actions/members';
import type { Member } from '@/server/queries/workspaces';

/** `isOwner`/`canManageMembers` come from the permission set, so both are false in archived workspaces. */
type Viewer = { userId: string; isOwner: boolean; canManageMembers: boolean };

export function MembersList({
  workspaceId,
  members,
  viewer,
}: {
  workspaceId: string;
  members: Member[];
  viewer: Viewer;
}) {
  return (
    <ul className="divide-y rounded-xl border bg-card shadow-elev-1">
      {members.map((m) => (
        <MemberRow key={m.userId} workspaceId={workspaceId} member={m} viewer={viewer} />
      ))}
    </ul>
  );
}

function MemberRow({
  workspaceId,
  member: m,
  viewer,
}: {
  workspaceId: string;
  member: Member;
  viewer: Viewer;
}) {
  const { pending, run } = useServerAction();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const isSelf = m.userId === viewer.userId;
  const canChangeRole = viewer.isOwner && !isSelf && m.role !== 'owner';
  // Mirrors remove_member: managers may remove members; only the owner may remove admins.
  const canRemove =
    !isSelf && m.role !== 'owner' && viewer.canManageMembers && (m.role === 'member' || viewer.isOwner);

  return (
    <li className="flex items-center gap-3 p-3 sm:p-4">
      <Avatar className="size-9">
        {m.avatarUrl && <AvatarImage src={m.avatarUrl} alt="" />}
        <AvatarFallback className="text-xs">{initials(m.fullName)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {m.fullName}
          {isSelf && <span className="font-normal text-muted-foreground"> (you)</span>}
        </p>
        <p className="truncate text-xs text-muted-foreground">{m.email}</p>
      </div>
      <Badge variant={m.role === 'member' ? 'outline' : 'secondary'}>{ROLE_LABELS[m.role]}</Badge>
      {(canChangeRole || canRemove) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Actions for ${m.fullName}`}
              disabled={pending}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canChangeRole && m.role === 'member' && (
              <DropdownMenuItem
                onSelect={() => run(() => setMemberRoleAction(workspaceId, m.userId, 'admin'))}
              >
                <ShieldCheck className="size-4" /> Make admin
              </DropdownMenuItem>
            )}
            {canChangeRole && m.role === 'admin' && (
              <DropdownMenuItem
                onSelect={() => run(() => setMemberRoleAction(workspaceId, m.userId, 'member'))}
              >
                <ShieldOff className="size-4" /> Remove admin role
              </DropdownMenuItem>
            )}
            {canRemove && (
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmRemove(true)}>
                <UserMinus className="size-4" /> Remove from workspace
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <AlertDialog open={confirmRemove} onOpenChange={(open) => !pending && setConfirmRemove(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {m.fullName}?</AlertDialogTitle>
            <AlertDialogDescription>
              They lose access to this workspace. Expenses and settlements involving them are kept, and they
              can only rejoin with an admin&apos;s approval.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={async () => {
                if ((await run(() => removeMemberAction(workspaceId, m.userId))).ok) setConfirmRemove(false);
              }}
            >
              Remove
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
