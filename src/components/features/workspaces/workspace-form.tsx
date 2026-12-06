'use client';

import { useState, useTransition } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { toast } from 'sonner';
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
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FormAlert } from '@/components/shared/form-alert';
import { SubmitButton } from '@/components/shared/submit-button';
import { WorkspaceAvatar } from '@/components/shared/workspace-avatar';
import { cn } from '@/lib/utils';
import { applyActionErrors } from '@/lib/forms';
import { workspaceSchema } from '@/lib/validation/workspaces';
import { createWorkspaceAction, updateWorkspaceAction } from '@/server/actions/workspaces';

const EMOJI_CHOICES = ['🏠', '✈️', '🍽️', '🎉', '💼', '🏖️', '🚗', '🛒', '🎓', '❤️', '⚽', '🏕️'];

type Values = z.input<typeof workspaceSchema>;
type Currency = { code: string; name: string; symbol: string };

export function WorkspaceForm({
  currencies,
  workspaceId,
  initial,
  disabled = false,
}: {
  currencies: Currency[];
  /** When set the form edits this workspace, otherwise it creates a new one. */
  workspaceId?: string;
  initial?: Values;
  disabled?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values, unknown, z.output<typeof workspaceSchema>>({
    resolver: zodResolver(workspaceSchema),
    defaultValues: initial ?? { name: '', description: '', defaultCurrency: 'INR', iconEmoji: '' },
  });
  const name = useWatch({ control: form.control, name: 'name' });
  const emoji = useWatch({ control: form.control, name: 'iconEmoji' });

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = workspaceId
        ? await updateWorkspaceAction(workspaceId, values)
        : await createWorkspaceAction(values);
      if (result && !result.ok) {
        setFormError(applyActionErrors(result, form.setError));
      } else if (result?.message) {
        toast.success(result.message);
        form.reset(values);
      }
    });
  });

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormAlert message={formError} />
        <fieldset disabled={disabled || pending} className="space-y-5">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Name</FormLabel>
                <FormControl>
                  <Input placeholder="Goa trip, Flat 4B, Team lunches…" maxLength={80} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="iconEmoji"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Icon</FormLabel>
                <div className="flex flex-wrap items-center gap-3">
                  <WorkspaceAvatar name={name || 'Workspace'} emoji={emoji || null} />
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Choose an emoji">
                    {EMOJI_CHOICES.map((e) => (
                      <button
                        key={e}
                        type="button"
                        aria-pressed={field.value === e}
                        onClick={() => field.onChange(field.value === e ? '' : e)}
                        className={cn(
                          'flex size-9 items-center justify-center rounded-md border text-lg transition-colors hover:bg-accent',
                          field.value === e && 'border-primary bg-primary/10',
                        )}
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                  <FormControl>
                    <Input
                      className="w-24"
                      placeholder="Other"
                      aria-label="Custom emoji"
                      maxLength={16}
                      {...field}
                      value={field.value ?? ''}
                    />
                  </FormControl>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Description (optional)</FormLabel>
                <FormControl>
                  <Textarea rows={3} maxLength={500} {...field} value={field.value ?? ''} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="defaultCurrency"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Currency</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className="w-full sm:w-72">
                      <SelectValue placeholder="Choose a currency" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {currencies.map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.symbol} · {c.name} ({c.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormDescription>
                  Used to display amounts. All amounts are kept with 2 decimal places.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>
        {!disabled && (
          <SubmitButton pending={pending} pendingLabel={workspaceId ? 'Saving…' : 'Creating…'}>
            {workspaceId ? 'Save changes' : 'Create workspace'}
          </SubmitButton>
        )}
      </form>
    </Form>
  );
}
