'use client';

import { useState, useTransition } from 'react';
import { Archive, ArchiveRestore, Crown, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { useServerAction } from '@/hooks/use-server-action';
import {
  archiveWorkspaceAction,
  leaveWorkspaceAction,
  restoreWorkspaceAction,
  transferOwnershipAction,
} from '@/server/actions/workspaces';

type Candidate = { userId: string; name: string; role: 'admin' | 'member' };

function Row({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function DangerZone({
  workspaceId,
  workspaceName,
  isOwner,
  archived,
  candidates,
}: {
  workspaceId: string;
  workspaceName: string;
  isOwner: boolean;
  archived: boolean;
  candidates: Candidate[];
}) {
  const archive = useServerAction();
  const transfer = useServerAction();
  const [newOwner, setNewOwner] = useState('');
  const [leaving, startLeaving] = useTransition();
  const newOwnerName = candidates.find((c) => c.userId === newOwner)?.name;

  return (
    <div className="divide-y">
      {isOwner && !archived && (
        <Row
          title="Transfer ownership"
          description="Make another member the owner. You stay in the workspace as an admin."
        >
          <ConfirmDialog
            trigger={
              <Button variant="outline" disabled={candidates.length === 0}>
                <Crown className="size-4" /> Transfer…
              </Button>
            }
            title="Transfer ownership"
            description={<p>The new owner gets full control of {workspaceName}, including archiving it.</p>}
            confirmLabel={newOwnerName ? `Make ${newOwnerName} owner` : 'Transfer'}
            pending={transfer.pending}
            onConfirm={async () => {
              if (!newOwner) {
                toast.error('Choose the new owner.');
                return false;
              }
              const ok = (await transfer.run(() => transferOwnershipAction(workspaceId, newOwner))).ok;
              if (ok) setNewOwner('');
              return ok;
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="new-owner">New owner</Label>
              <Select value={newOwner} onValueChange={setNewOwner}>
                <SelectTrigger id="new-owner" className="w-full">
                  <SelectValue placeholder="Choose a member" />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map((c) => (
                    <SelectItem key={c.userId} value={c.userId}>
                      {c.name} {c.role === 'admin' ? '(admin)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </ConfirmDialog>
        </Row>
      )}

      {isOwner &&
        (archived ? (
          <Row title="Restore workspace" description="Make the workspace editable again for all members.">
            <ConfirmDialog
              trigger={
                <Button variant="outline">
                  <ArchiveRestore className="size-4" /> Restore
                </Button>
              }
              title={`Restore ${workspaceName}?`}
              description="Members will be able to add expenses, settlements and budgets again."
              confirmLabel="Restore"
              pending={archive.pending}
              onConfirm={async () => (await archive.run(() => restoreWorkspaceAction(workspaceId))).ok}
            />
          </Row>
        ) : (
          <Row
            title="Archive workspace"
            description="Make the workspace read-only. Nothing is deleted and you can restore it later."
          >
            <ConfirmDialog
              trigger={
                <Button variant="destructive">
                  <Archive className="size-4" /> Archive
                </Button>
              }
              title={`Archive ${workspaceName}?`}
              description={
                <>
                  <p>
                    No one will be able to add or change expenses, settlements, budgets, members or
                    categories. History and reports stay available.
                  </p>
                  <p>Settle outstanding balances first if you can.</p>
                </>
              }
              confirmLabel="Archive"
              destructive
              pending={archive.pending}
              onConfirm={async () => (await archive.run(() => archiveWorkspaceAction(workspaceId))).ok}
            />
          </Row>
        ))}

      <Row
        title="Leave workspace"
        description={
          isOwner
            ? 'Transfer ownership to someone else before leaving.'
            : 'You lose access. Your expenses and balances remain in the workspace history.'
        }
      >
        <ConfirmDialog
          trigger={
            <Button variant="outline" disabled={isOwner}>
              <LogOut className="size-4" /> Leave
            </Button>
          }
          title={`Leave ${workspaceName}?`}
          description="You will need a join code or a new invitation to come back. If the workspace requires approval, an admin must approve you again."
          confirmLabel="Leave workspace"
          destructive
          pending={leaving}
          onConfirm={() =>
            new Promise<boolean>((resolve) => {
              startLeaving(async () => {
                // Redirects to /workspaces on success; only failures return.
                const result = await leaveWorkspaceAction(workspaceId);
                if (result && !result.ok) toast.error(result.error);
                resolve(false);
              });
            })
          }
        />
      </Row>
    </div>
  );
}
