'use client';

import { useState, useSyncExternalStore, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { format } from 'date-fns';
import { LocateFixed, Moon, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FormAlert } from '@/components/shared/form-alert';
import { SubmitButton } from '@/components/shared/submit-button';
import { usePersistedTheme } from '@/components/layout/theme-toggle';
import { applyActionErrors } from '@/lib/forms';
import { canonicalTimeZone, type TimeZoneOption } from '@/lib/format/time-zones';
import { cn } from '@/lib/utils';
import { DATE_FORMATS, profileSchema } from '@/lib/validation/profile';
import { updateProfileAction } from '@/server/actions/profile';
import { TimeZonePicker } from './time-zone-picker';

type Values = z.input<typeof profileSchema>;
type Currency = { code: string; name: string; symbol: string };

// A day whose parts are all distinguishable, so each format's order is obvious.
const SAMPLE_DAY = new Date(2026, 11, 31);

export function ProfileForm({
  initial,
  email,
  currencies,
  timeZones,
}: {
  initial: Values;
  email: string;
  currencies: Currency[];
  timeZones: TimeZoneOption[];
}) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values, unknown, z.output<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: initial,
  });

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = await updateProfileAction(values);
      if (!result.ok) {
        setFormError(applyActionErrors(result, form.setError));
        return;
      }
      if (result.message) toast.success(result.message);
      form.reset(values);
    });
  });

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="space-y-6" noValidate>
        <FormAlert message={formError} />
        <fieldset disabled={pending} className="grid gap-5 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="fullName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Full name</FormLabel>
                <FormControl>
                  <Input autoComplete="name" maxLength={100} {...field} />
                </FormControl>
                <FormDescription>Shown to the people in your workspaces.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className="space-y-2">
            <label htmlFor="profile-email" className="text-sm font-medium">
              Email
            </label>
            <Input id="profile-email" value={email} readOnly disabled />
            <p className="text-sm text-muted-foreground">Used to sign in. It can’t be changed here.</p>
          </div>

          <FormField
            control={form.control}
            name="preferredCurrency"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Preferred currency</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className="w-full">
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
                <FormDescription>Default for new workspaces, personal budgets and reports.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="timeZone"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormLabel>Time zone</FormLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <FormControl>
                    <TimeZonePicker
                      value={field.value}
                      onChange={(v) => field.onChange(v)}
                      options={timeZones}
                      invalid={Boolean(fieldState.error)}
                    />
                  </FormControl>
                </div>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto px-0 text-xs"
                  onClick={() => {
                    const zone = canonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? '');
                    if (zone) form.setValue('timeZone', zone, { shouldDirty: true, shouldValidate: true });
                  }}
                >
                  <LocateFixed className="size-3.5" /> Use this device’s time zone
                </Button>
                <FormDescription>Decides what “today” means for dates and budget periods.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="dateFormat"
            render={({ field }) => (
              <FormItem className="sm:col-span-2">
                <FormLabel>Date format</FormLabel>
                <div
                  role="radiogroup"
                  aria-label="Date format"
                  className="grid grid-cols-2 gap-2 lg:grid-cols-4"
                >
                  {DATE_FORMATS.map((f) => {
                    const checked = field.value === f;
                    return (
                      <button
                        key={f}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        onClick={() => field.onChange(f)}
                        className={cn(
                          'rounded-xl border px-3 py-2.5 text-left transition-colors outline-none hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring/50',
                          checked && 'border-primary bg-primary/6 ring-1 ring-primary/30',
                        )}
                      >
                        <span className="block text-sm font-semibold tabular-nums">
                          {format(SAMPLE_DAY, f)}
                        </span>
                        <span className="block font-mono text-[11px] text-muted-foreground">{f}</span>
                      </button>
                    );
                  })}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>
        <SubmitButton pending={pending} pendingLabel="Saving…" disabled={!form.formState.isDirty}>
          Save changes
        </SubmitButton>
      </form>
    </Form>
  );
}

const noopSubscribe = () => () => {};

/** Light/dark switch; saved to the profile so every device follows it. */
export function AppearancePicker() {
  const { resolvedTheme, change } = usePersistedTheme();
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const options = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
  ] as const;
  return (
    <div role="radiogroup" aria-label="Theme" className="grid max-w-sm grid-cols-2 gap-2">
      {options.map(({ value, label, icon: Icon }) => {
        const checked = hydrated && resolvedTheme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => change(value)}
            className={cn(
              'group overflow-hidden rounded-xl border text-left transition-colors outline-none hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring/50',
              checked && 'border-primary ring-1 ring-primary/30',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'flex h-16 flex-col gap-1.5 p-2.5',
                value === 'light' ? 'bg-slate-100' : 'bg-slate-900',
              )}
            >
              <span
                className={cn('h-2 w-1/2 rounded', value === 'light' ? 'bg-slate-300' : 'bg-slate-700')}
              />
              <span className="h-2 w-3/4 rounded bg-linear-to-r from-[#4f4fd6] to-[#a95fc4]" />
              <span
                className={cn('h-2 w-2/3 rounded', value === 'light' ? 'bg-slate-300' : 'bg-slate-700')}
              />
            </span>
            <span className="flex items-center gap-2 px-3 py-2 text-sm font-medium">
              <Icon className="size-4" /> {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
