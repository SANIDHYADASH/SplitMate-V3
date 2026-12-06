'use client';

import { useSyncExternalStore } from 'react';
import { KeyRound, Link2, RefreshCw, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { CopyButton } from '@/components/shared/copy-button';
import { useServerAction } from '@/hooks/use-server-action';
import { regenerateJoinCodeAction, setJoinSettingsAction } from '@/server/actions/workspaces';

const noopSubscribe = () => () => undefined;

export function JoinCodeCard({
  workspaceId,
  workspaceName,
  code,
  enabled,
  requiresApproval,
  canManage,
  archived,
}: {
  workspaceId: string;
  workspaceName: string;
  code: string;
  enabled: boolean;
  requiresApproval: boolean;
  canManage: boolean;
  archived: boolean;
}) {
  const regenerate = useServerAction();
  const settings = useServerAction();
  const canShare = useSyncExternalStore(
    noopSubscribe,
    () => typeof navigator.share === 'function',
    () => false,
  );
  const usable = enabled && !archived;

  const joinLink = () => `${window.location.origin}/join/${code}`;

  const saveSettings = (next: { enabled: boolean; requiresApproval: boolean }) =>
    settings.run(() => setJoinSettingsAction(workspaceId, next));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="size-4" /> Join code
        </CardTitle>
        <CardDescription>
          {archived
            ? 'Archived workspaces cannot be joined.'
            : !enabled
              ? 'Joining with a code is turned off.'
              : requiresApproval
                ? 'Anyone with this code can ask to join. An admin approves each request.'
                : 'Anyone with this code can join immediately. Share it only with people you trust.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <p
            className={`rounded-lg border bg-muted px-4 py-2 font-mono text-3xl font-semibold tracking-[0.35em] ${usable ? '' : 'text-muted-foreground line-through'}`}
            aria-label={`Join code ${code.split('').join(' ')}`}
          >
            {code}
          </p>
          {usable && (
            <div className="flex flex-wrap gap-2">
              <CopyButton value={code} label="Copy code" />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(joinLink());
                    toast.success('Invite link copied.');
                  } catch {
                    toast.error('Could not copy the link.');
                  }
                }}
              >
                <Link2 className="size-4" /> Copy link
              </Button>
              {canShare && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    navigator
                      .share({
                        title: `Join ${workspaceName} on SplitMate`,
                        text: `Join "${workspaceName}" on SplitMate with code ${code}`,
                        url: joinLink(),
                      })
                      .catch(() => undefined)
                  }
                >
                  <Share2 className="size-4" /> Share
                </Button>
              )}
            </div>
          )}
        </div>

        {canManage && !archived && (
          <div className="space-y-4 border-t pt-4">
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="join-enabled" className="flex-col items-start gap-0.5">
                <span>Allow joining with code</span>
                <span className="text-xs font-normal text-muted-foreground">Turn off to stop new joins.</span>
              </Label>
              <Switch
                id="join-enabled"
                checked={enabled}
                disabled={settings.pending}
                onCheckedChange={(v) => saveSettings({ enabled: v, requiresApproval })}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="join-approval" className="flex-col items-start gap-0.5">
                <span>Require approval</span>
                <span className="text-xs font-normal text-muted-foreground">
                  Owner or admins approve each join request.
                </span>
              </Label>
              <Switch
                id="join-approval"
                checked={requiresApproval}
                disabled={settings.pending}
                onCheckedChange={(v) => saveSettings({ enabled, requiresApproval: v })}
              />
            </div>
            <ConfirmDialog
              trigger={
                <Button variant="outline" size="sm">
                  <RefreshCw className="size-4" /> Generate new code
                </Button>
              }
              title="Generate a new join code?"
              description="The current code stops working immediately. People who already joined are not affected."
              confirmLabel="Generate new code"
              pending={regenerate.pending}
              onConfirm={async () => (await regenerate.run(() => regenerateJoinCodeAction(workspaceId))).ok}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
