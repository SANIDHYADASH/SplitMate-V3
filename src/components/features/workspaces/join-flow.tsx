'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Clock, Loader2, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormAlert } from '@/components/shared/form-alert';
import { WorkspaceAvatar } from '@/components/shared/workspace-avatar';
import { JOIN_CODE_PATTERN, normalizeJoinCode } from '@/lib/validation/workspaces';
import type { ActionResult } from '@/lib/action-result';
import { joinWorkspaceAction, previewJoinCodeAction, type JoinPreview } from '@/server/actions/workspaces';

type Step = { kind: 'enter' } | { kind: 'preview'; preview: JoinPreview } | { kind: 'pending'; name: string };

/** `initialPreview` is the server-side lookup of a code from a shared link; the user still confirms the join. */
export function JoinFlow({
  initialCode,
  initialPreview,
}: {
  initialCode: string;
  initialPreview: ActionResult<JoinPreview> | null;
}) {
  const router = useRouter();
  const [code, setCode] = useState(() => normalizeJoinCode(initialCode));
  const [step, setStep] = useState<Step>(() =>
    initialPreview?.ok ? { kind: 'preview', preview: initialPreview.data } : { kind: 'enter' },
  );
  const [error, setError] = useState<string | null>(() =>
    initialPreview && !initialPreview.ok ? initialPreview.error : null,
  );
  const [pending, startTransition] = useTransition();

  const preview = (value: string) => {
    setError(null);
    startTransition(async () => {
      const result = await previewJoinCodeAction(value);
      if (!result.ok) setError(result.error);
      else setStep({ kind: 'preview', preview: result.data });
    });
  };

  const join = () => {
    setError(null);
    startTransition(async () => {
      const result = await joinWorkspaceAction(code);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.data.status === 'pending' && step.kind === 'preview') {
        setStep({ kind: 'pending', name: step.preview.name });
        return;
      }
      router.push(`/w/${result.data.workspaceId}`);
    });
  };

  if (step.kind === 'pending') {
    return (
      <Card>
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex size-12 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
            <Clock className="size-6" />
          </div>
          <CardTitle>Request sent</CardTitle>
          <CardDescription>
            An admin of <strong>{step.name}</strong> needs to approve your request. You will get a
            notification when they respond.
          </CardDescription>
        </CardHeader>
        <CardFooter className="justify-center">
          <Button asChild variant="outline">
            <Link href="/workspaces">Go to workspaces</Link>
          </Button>
        </CardFooter>
      </Card>
    );
  }

  if (step.kind === 'preview') {
    const p = step.preview;
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-medium text-muted-foreground">Confirm the workspace</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormAlert message={error} />
          <div className="flex items-start gap-4">
            <WorkspaceAvatar name={p.name} emoji={p.iconEmoji} size="lg" />
            <div className="min-w-0 space-y-1">
              <p className="text-lg font-semibold break-words">{p.name}</p>
              {p.description && <p className="text-sm break-words text-muted-foreground">{p.description}</p>}
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Users className="size-4" /> {p.memberCount} {p.memberCount === 1 ? 'member' : 'members'}
              </p>
            </div>
          </div>
          {p.membership === 'member' && (
            <p className="flex items-center gap-2 rounded-md bg-primary/10 p-3 text-sm text-primary">
              <CheckCircle2 className="size-4 shrink-0" /> You are already a member of this workspace.
            </p>
          )}
          {p.membership === 'pending' && (
            <p className="flex items-center gap-2 rounded-md bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
              <Clock className="size-4 shrink-0" /> Your request to join is waiting for approval.
            </p>
          )}
          {p.membership === 'none' && p.requiresApproval && (
            <p className="flex items-center gap-2 rounded-md bg-muted p-3 text-sm text-muted-foreground">
              <ShieldCheck className="size-4 shrink-0" /> An admin must approve new members before you can
              join.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Members can see the workspace&apos;s expenses, balances and the names and emails of other members.
            Only join workspaces from people you know.
          </p>
        </CardContent>
        <CardFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button
            variant="ghost"
            onClick={() => {
              setError(null);
              setStep({ kind: 'enter' });
            }}
            disabled={pending}
          >
            <ArrowLeft className="size-4" /> Use a different code
          </Button>
          {p.membership === 'member' ? (
            <Button asChild>
              <Link href={`/w/${p.workspaceId}`}>Open workspace</Link>
            </Button>
          ) : p.membership === 'pending' ? (
            <Button asChild variant="outline">
              <Link href="/workspaces">View my requests</Link>
            </Button>
          ) : (
            <Button onClick={join} disabled={pending} aria-busy={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              {p.requiresApproval ? 'Request to join' : 'Join workspace'}
            </Button>
          )}
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!JOIN_CODE_PATTERN.test(code)) {
            setError('Codes are 4 characters (letters and digits 2–9).');
            return;
          }
          preview(code);
        }}
      >
        <CardHeader>
          <CardTitle>Enter a join code</CardTitle>
          <CardDescription>Ask a member of the workspace for its 4-character code.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormAlert message={error} />
          <div className="space-y-2">
            <Label htmlFor="join-code">Join code</Label>
            <Input
              id="join-code"
              value={code}
              onChange={(e) => setCode(normalizeJoinCode(e.target.value))}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              inputMode="text"
              placeholder="AB2C"
              aria-invalid={Boolean(error)}
              className="h-14 text-center font-mono text-3xl tracking-[0.5em] uppercase"
              autoFocus
            />
          </div>
        </CardContent>
        <CardFooter className="mt-6">
          <Button
            type="submit"
            className="w-full"
            disabled={pending || code.length !== 4}
            aria-busy={pending}
          >
            {pending && <Loader2 className="size-4 animate-spin" />}
            Continue
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
