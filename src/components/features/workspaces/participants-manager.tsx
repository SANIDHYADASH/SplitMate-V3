'use client';

import { useState } from 'react';
import { Archive, ArchiveRestore, Link2, Mail, MoreHorizontal, Pencil, Phone, UserPlus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState } from '@/components/shared/empty-state';
import { GuestDialog } from '@/components/features/workspaces/guest-dialog';
import { useServerAction } from '@/hooks/use-server-action';
import { linkGuestToMemberAction, setGuestArchivedAction } from '@/server/actions/participants';
import type { Participant } from '@/server/queries/workspaces';

type Viewer = { userId: string; isAdmin: boolean; canAddGuests: boolean };
type LinkTarget = { participantId: string; name: string };

export function ParticipantsManager({
  workspaceId,
  participants,
  linkTargets,
  viewer,
}: {
  workspaceId: string;
  participants: Participant[];
  /** Participants of active members – targets for merging a guest. */
  linkTargets: LinkTarget[];
  viewer: Viewer;
}) {
  const [adding, setAdding] = useState(false);
  const members = participants.filter((p) => !p.isGuest);
  const guests = participants.filter((p) => p.isGuest && !p.archivedAt);
  const archived = participants.filter((p) => p.isGuest && p.archivedAt);

  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="guests-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="guests-heading" className="text-xl font-semibold tracking-tight">
            Guests <span className="tabular font-normal text-muted-foreground">({guests.length})</span>
          </h2>
          {viewer.canAddGuests && (
            <Button onClick={() => setAdding(true)}>
              <UserPlus className="size-4" /> Add guest
            </Button>
          )}
        </div>
        {guests.length === 0 ? (
          <EmptyState
            icon={UserPlus}
            title="No guests yet"
            description="Add people who don't use SplitMate so you can split expenses with them."
            className="py-10 sm:py-12"
          />
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-elev-1">
            {guests.map((g) => (
              <GuestRow
                key={g.id}
                workspaceId={workspaceId}
                guest={g}
                viewer={viewer}
                linkTargets={linkTargets}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="member-participants-heading">
        <h2 id="member-participants-heading" className="text-xl font-semibold tracking-tight">
          Members <span className="tabular font-normal text-muted-foreground">({members.length})</span>
        </h2>
        <p className="text-sm text-muted-foreground">
          Every member is a participant automatically. Former members stay listed so their history is kept.
        </p>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-elev-1">
          {members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 p-3 text-sm sm:p-4">
              <span className="min-w-0 flex-1 truncate">
                {m.displayName}
                {m.userId === viewer.userId && <span className="text-muted-foreground"> (you)</span>}
              </span>
              {!linkTargets.some((t) => t.participantId === m.id) && (
                <Badge variant="outline">Former member</Badge>
              )}
            </li>
          ))}
        </ul>
      </section>

      {archived.length > 0 && (
        <section className="space-y-3" aria-labelledby="archived-guests-heading">
          <h2 id="archived-guests-heading" className="text-sm font-medium text-muted-foreground">
            Archived guests ({archived.length})
          </h2>
          <ul className="divide-y rounded-xl border bg-card opacity-80">
            {archived.map((g) => (
              <GuestRow
                key={g.id}
                workspaceId={workspaceId}
                guest={g}
                viewer={viewer}
                linkTargets={linkTargets}
              />
            ))}
          </ul>
        </section>
      )}

      <GuestDialog workspaceId={workspaceId} open={adding} onOpenChange={setAdding} />
    </div>
  );
}

function GuestRow({
  workspaceId,
  guest: g,
  viewer,
  linkTargets,
}: {
  workspaceId: string;
  guest: Participant;
  viewer: Viewer;
  linkTargets: LinkTarget[];
}) {
  const { pending, run } = useServerAction();
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState(false);
  // Mirrors private.require_guest_editor: admins, or the guest's creator while they may add guests.
  const canEdit = viewer.isAdmin || (g.createdBy === viewer.userId && viewer.canAddGuests);
  const isArchived = Boolean(g.archivedAt);

  return (
    <li className="flex items-center gap-3 p-3 sm:p-4">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{g.displayName}</p>
        {(g.email || g.phone) && (
          <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {g.email && (
              <span className="inline-flex items-center gap-1">
                <Mail className="size-3" /> {g.email}
              </span>
            )}
            {g.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="size-3" /> {g.phone}
              </span>
            )}
          </p>
        )}
      </div>
      <Badge variant="outline">Guest</Badge>
      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Actions for ${g.displayName}`}
              disabled={pending}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!isArchived && (
              <DropdownMenuItem onSelect={() => setEditing(true)}>
                <Pencil className="size-4" /> Edit
              </DropdownMenuItem>
            )}
            {viewer.isAdmin && !isArchived && linkTargets.length > 0 && (
              <DropdownMenuItem onSelect={() => setLinking(true)}>
                <Link2 className="size-4" /> Merge into a member…
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => run(() => setGuestArchivedAction(g.id, !isArchived))}>
              {isArchived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
              {isArchived ? 'Restore' : 'Archive'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {editing && (
        <GuestDialog
          workspaceId={workspaceId}
          open={editing}
          onOpenChange={setEditing}
          guest={{ id: g.id, displayName: g.displayName, email: g.email, phone: g.phone }}
        />
      )}
      {linking && <LinkGuestDialog guest={g} targets={linkTargets} onClose={() => setLinking(false)} />}
    </li>
  );
}

function LinkGuestDialog({
  guest,
  targets,
  onClose,
}: {
  guest: Participant;
  targets: LinkTarget[];
  onClose: () => void;
}) {
  const [target, setTarget] = useState<string>('');
  const { pending, run } = useServerAction();
  const targetName = targets.find((t) => t.participantId === target)?.name;

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Merge {guest.displayName} into a member</DialogTitle>
          <DialogDescription>
            Use this when a guest has joined SplitMate. All of the guest&apos;s expenses, shares and
            settlements move to the member and the guest is archived. Settlements between the two are voided.
            This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="link-target">Member</Label>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger id="link-target" className="w-full">
              <SelectValue placeholder="Choose a member" />
            </SelectTrigger>
            <SelectContent>
              {targets.map((t) => (
                <SelectItem key={t.participantId} value={t.participantId}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!target || pending}
            onClick={async () => {
              if ((await run(() => linkGuestToMemberAction(guest.id, target))).ok) onClose();
            }}
          >
            {targetName ? `Merge into ${targetName}` : 'Merge'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
