'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { FormAlert } from '@/components/shared/form-alert';
import { SubmitButton } from '@/components/shared/submit-button';
import { useServerAction } from '@/hooks/use-server-action';
import { applyActionErrors } from '@/lib/forms';
import { guestSchema } from '@/lib/validation/workspaces';
import { createGuestAction, updateGuestAction, type DuplicateCandidate } from '@/server/actions/participants';

type Values = z.input<typeof guestSchema>;

const REASONS: Record<DuplicateCandidate['reason'], string> = {
  email: 'same email',
  phone: 'same phone',
  name: 'same name',
  similar_name: 'similar name',
};

export function GuestDialog({
  workspaceId,
  open,
  onOpenChange,
  guest,
  onCreated,
  onSelectExisting,
}: {
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When set the dialog edits this guest. */
  guest?: { id: string; displayName: string; email: string | null; phone: string | null };
  /** Called with the new guest after creation (e.g. to include them in an expense). */
  onCreated?: (participant: { id: string; displayName: string }) => void;
  /** When set, active duplicate candidates get a “Use” button instead of forcing a new guest. */
  onSelectExisting?: (participant: { id: string; displayName: string }) => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[] | null>(null);
  const { pending, run } = useServerAction();
  const form = useForm<Values, unknown, z.output<typeof guestSchema>>({
    resolver: zodResolver(guestSchema),
    defaultValues: {
      displayName: guest?.displayName ?? '',
      email: guest?.email ?? '',
      phone: guest?.phone ?? '',
    },
  });

  const close = () => {
    onOpenChange(false);
    form.reset();
    setFormError(null);
    setDuplicates(null);
  };

  const submit = (confirm: boolean) =>
    form.handleSubmit(async (values) => {
      setFormError(null);
      if (guest) {
        const result = await run(() => updateGuestAction(guest.id, values));
        if (!result.ok) setFormError(applyActionErrors(result, form.setError));
        else close();
        return;
      }
      const result = await run(() => createGuestAction(workspaceId, values, confirm));
      if (!result.ok) {
        setFormError(applyActionErrors(result, form.setError));
      } else if (result.data.status === 'duplicates') {
        setDuplicates(result.data.candidates);
      } else {
        onCreated?.({ id: result.data.id, displayName: values.displayName });
        close();
      }
    });

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && (next ? onOpenChange(true) : close())}>
      <DialogContent>
        <Form {...form}>
          <form onSubmit={submit(false)} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>{guest ? 'Edit guest' : 'Add a guest'}</DialogTitle>
              <DialogDescription>
                Guests are people without a SplitMate account. You can include them in expenses and settle up
                with them. Contact details are only visible to admins and whoever added the guest.
              </DialogDescription>
            </DialogHeader>
            <FormAlert message={formError} />
            {duplicates ? (
              <div className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                <p className="flex items-center gap-2 text-sm font-medium text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="size-4" /> This person may already be here
                </p>
                <ul className="space-y-1.5 text-sm">
                  {duplicates.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{d.display_name}</span>
                      <Badge variant="outline">{d.is_guest ? 'Guest' : 'Member'}</Badge>
                      {d.archived && <Badge variant="secondary">Archived</Badge>}
                      <span className="text-xs text-muted-foreground">{REASONS[d.reason]}</span>
                      {onSelectExisting && !d.archived && (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="ml-auto h-auto p-0"
                          onClick={() => {
                            onSelectExisting({ id: d.id, displayName: d.display_name });
                            close();
                          }}
                        >
                          Use this person
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  Use the existing participant (restore it if archived) to keep balances in one place, or add
                  a new guest anyway if this is a different person.
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDuplicates(null)}
                    disabled={pending}
                  >
                    Edit details
                  </Button>
                  <Button type="button" size="sm" onClick={submit(true)} disabled={pending}>
                    Add anyway
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <FormField
                  control={form.control}
                  name="displayName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Name</FormLabel>
                      <FormControl>
                        <Input maxLength={80} autoComplete="off" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email (optional)</FormLabel>
                      <FormControl>
                        <Input type="email" autoComplete="off" {...field} value={field.value ?? ''} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Phone (optional)</FormLabel>
                      <FormControl>
                        <Input type="tel" autoComplete="off" {...field} value={field.value ?? ''} />
                      </FormControl>
                      <FormDescription>Helps avoid adding the same person twice.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <DialogFooter>
                  <SubmitButton pending={pending} pendingLabel="Saving…">
                    {guest ? 'Save' : 'Add guest'}
                  </SubmitButton>
                </DialogFooter>
              </>
            )}
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
