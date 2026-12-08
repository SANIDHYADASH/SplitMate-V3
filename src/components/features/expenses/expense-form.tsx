'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { toast } from 'sonner';
import { CheckCircle2, CircleAlert, FileText, Paperclip, UserPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { AppIcon } from '@/components/shared/app-icon';
import { FormAlert } from '@/components/shared/form-alert';
import { ProgressMeter } from '@/components/shared/progress-meter';
import { SubmitButton } from '@/components/shared/submit-button';
import { GuestDialog } from '@/components/features/workspaces/guest-dialog';
import { recordReceipts, uploadReceiptFiles } from '@/components/features/expenses/receipt-upload';
import type { FormParticipant } from '@/components/features/expenses/expense-form-values';
import { applyActionErrors } from '@/lib/forms';
import { isNavigationError } from '@/lib/navigation';
import { initials } from '@/lib/format/text';
import { cn } from '@/lib/utils';
import { formatMoney, minorToInput, parseMinor, sumMinor, type CurrencyFormat } from '@/lib/domain/money';
import {
  computeSplit,
  SPLIT_METHOD_LABELS,
  SPLIT_METHODS,
  splitErrorMessage,
  type SplitMethod,
} from '@/lib/domain/splits';
import { MAX_RECEIPTS_PER_EXPENSE, RECEIPT_MIME_TYPES } from '@/lib/images';
import {
  expenseFormSchema,
  parseSplitInput,
  SPLIT_INPUT_FIELD,
  splitEntries,
  type EntryKind,
  type ExpenseFormValues,
} from '@/lib/validation/expenses';
import { createExpenseAction, updateExpenseAction } from '@/server/actions/expenses';

type Output = z.output<typeof expenseFormSchema>;
type Option = { id: string; name: string; icon: string; color?: string; archived: boolean };

const METHOD_HINTS: Record<SplitMethod, string> = {
  equal: 'Everyone ticked pays the same. Leftover paise go to the first people in the list.',
  exact: 'Enter what each person owes. The amounts must add up to the total.',
  percentage: 'Enter a percentage for each person. They must add up to 100%.',
  shares: 'Split by ratio, e.g. 2 shares pay twice as much as 1 share.',
  adjustment: 'Split equally, then add (+) or deduct (−) a fixed amount per person.',
};

const INCOME_METHOD_HINTS: Record<SplitMethod, string> = {
  equal: 'Everyone ticked gets the same. Leftover paise go to the first people in the list.',
  exact: 'Enter what each person gets. The amounts must add up to the total.',
  percentage: 'Enter a percentage for each person. They must add up to 100%.',
  shares: 'Split by ratio, e.g. 2 shares get twice as much as 1 share.',
  adjustment: 'Split equally, then add (+) or deduct (−) a fixed amount per person.',
};

const KIND_OPTIONS: Array<{ value: EntryKind; label: string }> = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
];

const NONE = '__none';
/** 100% in the percentage inputs' minor units (hundredths of a percent). */
const PERCENT_TOTAL = 10_000;

export function ExpenseForm({
  workspaceId,
  mode,
  expenseId,
  expectedUpdatedAt,
  initial,
  participants,
  categories,
  paymentMethods,
  currency,
  canAddGuests,
  cancelHref,
}: {
  workspaceId: string;
  mode: 'create' | 'edit';
  expenseId?: string;
  expectedUpdatedAt?: string;
  initial: ExpenseFormValues;
  participants: FormParticipant[];
  categories: Option[];
  paymentMethods: Option[];
  currency: CurrencyFormat & { symbol: string };
  canAddGuests: boolean;
  cancelHref: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const [addedPeople, setAddedPeople] = useState<FormParticipant[]>([]);
  const [guestOpen, setGuestOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const form = useForm<ExpenseFormValues, unknown, Output>({
    resolver: zodResolver(expenseFormSchema),
    defaultValues: initial,
  });
  const { fields, append } = useFieldArray({ control: form.control, name: 'splits' });

  const people = useMemo(() => {
    const map = new Map<string, FormParticipant>();
    // Server data wins: once a revalidation brings a just-added guest back, that entry replaces ours.
    for (const p of [...addedPeople, ...participants]) map.set(p.id, p);
    return map;
  }, [participants, addedPeople]);
  const nameOf = (id: string) => people.get(id)?.displayName ?? 'Unknown';

  const amountText = useWatch({ control: form.control, name: 'amount' });
  const method = useWatch({ control: form.control, name: 'splitMethod' });
  const rows = useWatch({ control: form.control, name: 'splits' });
  const payerId = useWatch({ control: form.control, name: 'paidByParticipantId' });
  const isIncome = useWatch({ control: form.control, name: 'kind' }) === 'income';
  const money = (minor: number) => formatMoney(minor, currency);

  const amountMinor = parseMinor(amountText ?? '');
  const includedCount = rows.filter((r) => r.included).length;
  const preview = useMemo(() => {
    const entries = splitEntries(method, rows);
    if (amountMinor === null || amountMinor < 1)
      return { shares: new Map<string, number>(), error: 'Enter the amount to see each share.' };
    if (!entries) return { shares: new Map<string, number>(), error: 'Fix the highlighted values.' };
    const outcome = computeSplit(amountMinor, method, entries);
    if (!outcome.ok) {
      return {
        shares: new Map<string, number>(),
        error: splitErrorMessage(
          outcome.error,
          (m) => formatMoney(m, currency),
          (id) => people.get(id)?.displayName ?? 'someone',
        ),
      };
    }
    return { shares: new Map(outcome.shares.map((s) => [s.participantId, s.shareMinor])), error: null };
  }, [amountMinor, method, rows, currency, people]);

  let allocation: { total: number; target: number; label: string } | null = null;
  if (method === 'exact' || method === 'percentage') {
    const values = rows
      .filter((r) => r.included)
      .map((r) => parseSplitInput(method, r))
      .map((v) => (v.ok ? (v.value ?? 0) : 0));
    const total = sumMinor(values);
    allocation =
      method === 'exact'
        ? { total, target: amountMinor ?? 0, label: `${money(total)} of ${money(amountMinor ?? 0)} assigned` }
        : { total, target: PERCENT_TOTAL, label: `${minorToInput(total) || '0'}% of 100% assigned` };
  }

  const includeAll = (included: boolean) =>
    fields.forEach((_, i) => form.setValue(`splits.${i}.included`, included, { shouldDirty: true }));

  const addPerson = (person: { id: string; displayName: string }) => {
    const index = rows.findIndex((r) => r.participantId === person.id);
    if (index >= 0) {
      form.setValue(`splits.${index}.included`, true, { shouldDirty: true });
      return;
    }
    // Creating a guest revalidates the page, so the server list may already contain them.
    if (!people.has(person.id))
      setAddedPeople((prev) => [...prev, { ...person, isGuest: true, isMe: false, archived: false }]);
    append({ participantId: person.id, included: true, exact: '', percent: '', shares: '1', adjustment: '' });
  };

  const payerOptions = useMemo(
    () => [...people.values()].filter((p) => !p.archived || p.id === initial.paidByParticipantId),
    [people, initial.paidByParticipantId],
  );

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const accepted = Array.from(list).filter((f) =>
      (RECEIPT_MIME_TYPES as readonly string[]).includes(f.type),
    );
    if (accepted.length < list.length)
      toast.error('Only JPG, PNG and WebP images or PDF files can be attached.');
    setFiles((prev) => {
      const next = [...prev, ...accepted];
      if (next.length > MAX_RECEIPTS_PER_EXPENSE)
        toast.error(`You can attach up to ${MAX_RECEIPTS_PER_EXPENSE} receipts.`);
      return next.slice(0, MAX_RECEIPTS_PER_EXPENSE);
    });
  };

  const onSubmit = form.handleSubmit(() => {
    setFormError(null);
    const values = form.getValues();
    // Successful saves end in a server redirect: the action call rejects with a navigation error
    // while the router shows the expense, which arrived in the same response.
    let createdId: string | null = null;
    const noun = values.kind === 'income' ? 'Income' : 'Expense';
    let successMessage = `${noun} ${mode === 'edit' ? 'updated' : 'added'}.`;
    startTransition(async () => {
      try {
        if (mode === 'edit' && expenseId) {
          const result = await updateExpenseAction(workspaceId, expenseId, values, expectedUpdatedAt ?? null);
          if (!result.ok) setFormError(applyActionErrors(result, form.setError));
          return;
        }
        const result = await createExpenseAction(workspaceId, values, files.length > 0);
        if (!result.ok) {
          setFormError(applyActionErrors(result, form.setError));
          return;
        }
        // Only reached with receipts: upload them in parallel, then attach all and open the expense.
        const id = (createdId = result.data.id);
        setUploadStatus(files.length === 1 ? 'Uploading receipt…' : `Uploading ${files.length} receipts…`);
        const { uploaded, errors } = await uploadReceiptFiles(workspaceId, id, files);
        errors.forEach((e) => toast.error(e));
        const failedMessage = (failed: number) =>
          `${noun} added. ${failed} receipt${failed === 1 ? '' : 's'} could not be attached – try again from its page.`;
        if (errors.length > 0) successMessage = failedMessage(errors.length);
        const attached = await recordReceipts(workspaceId, id, uploaded, true);
        if (!attached.ok) {
          toast.error(attached.error);
          toast.success(failedMessage(files.length));
          router.push(`/w/${workspaceId}/expenses/${id}`);
        }
      } catch (e) {
        setUploadStatus(null);
        if (isNavigationError(e)) {
          toast.success(successMessage);
          return;
        }
        const error = 'Something went wrong. Please check your connection and try again.';
        if (!createdId) {
          setFormError(error);
          return;
        }
        // The expense exists; don't let a retry create it twice.
        toast.error(error);
        router.push(`/w/${workspaceId}/expenses/${createdId}`);
      }
    });
  });

  const field = SPLIT_INPUT_FIELD[method];
  const submitted = form.formState.submitCount > 0;

  return (
    <>
      <Form {...form}>
        <form onSubmit={onSubmit} noValidate className="space-y-6">
          <FormAlert message={formError} />
          <fieldset disabled={pending} className="space-y-6">
            <Card>
              <CardHeader className="gap-4">
                <CardTitle className="text-base">Details</CardTitle>
                <div
                  role="radiogroup"
                  aria-label="Entry type"
                  className="inline-flex w-full gap-1 rounded-lg bg-muted p-1 sm:w-auto sm:justify-self-start"
                >
                  {KIND_OPTIONS.map((k) => {
                    const active = (isIncome ? 'income' : 'expense') === k.value;
                    return (
                      <button
                        key={k.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          form.setValue('kind', k.value, { shouldDirty: true });
                          form.clearErrors(['categoryId', 'paidByParticipantId']);
                        }}
                        className={cn(
                          'h-8 flex-1 rounded-md px-4 text-sm whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none',
                          active
                            ? 'bg-card font-medium text-foreground shadow-elev-1'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {k.label}
                      </button>
                    );
                  })}
                </div>
                {isIncome && (
                  <CardDescription>
                    Money someone received for the group, e.g. a refund, a returned deposit or shared
                    winnings. They owe each person below their share.
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent className="grid gap-5 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="title"
                  render={({ field: f }) => (
                    <FormItem className="sm:col-span-2">
                      <FormLabel>Title</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={isIncome ? 'Hotel deposit refund' : 'Dinner at the beach shack'}
                          maxLength={120}
                          autoComplete="off"
                          {...f}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="amount"
                  render={({ field: f }) => (
                    <FormItem>
                      <FormLabel>Amount</FormLabel>
                      <div className="relative">
                        <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-base font-medium text-muted-foreground">
                          {currency.symbol}
                        </span>
                        <FormControl>
                          <Input
                            inputMode="decimal"
                            autoComplete="off"
                            placeholder="0.00"
                            className="money h-12 pl-10 text-xl font-semibold md:text-xl"
                            maxLength={20}
                            {...f}
                          />
                        </FormControl>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="expenseDate"
                  render={({ field: f }) => (
                    <FormItem>
                      <FormLabel>Date</FormLabel>
                      <FormControl>
                        <Input type="date" min="2000-01-01" max="2100-12-31" className="h-12" {...f} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="categoryId"
                  render={({ field: f }) => (
                    <FormItem>
                      <FormLabel>{isIncome ? 'Category (optional)' : 'Category'}</FormLabel>
                      <Select
                        value={isIncome ? f.value || NONE : (f.value ?? '')}
                        onValueChange={(v) => f.onChange(v === NONE ? '' : v)}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Choose a category" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {isIncome && <SelectItem value={NONE}>No category</SelectItem>}
                          {categories.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              <span
                                className="flex size-5 items-center justify-center rounded text-white"
                                style={{ backgroundColor: c.color }}
                              >
                                <AppIcon name={c.icon} className="size-3" />
                              </span>
                              {c.name}
                              {c.archived && ' (archived)'}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="paymentMethodId"
                  render={({ field: f }) => (
                    <FormItem>
                      <FormLabel>Payment method (optional)</FormLabel>
                      <Select value={f.value || NONE} onValueChange={(v) => f.onChange(v === NONE ? '' : v)}>
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value={NONE}>Not specified</SelectItem>
                          {paymentMethods.map((m) => (
                            <SelectItem key={m.id} value={m.id}>
                              <AppIcon name={m.icon} className="size-4" />
                              {m.name}
                              {m.archived && ' (archived)'}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="paidByParticipantId"
                  render={({ field: f }) => (
                    <FormItem className="sm:col-span-2">
                      <FormLabel>{isIncome ? 'Received by' : 'Paid by'}</FormLabel>
                      <Select value={f.value ?? ''} onValueChange={f.onChange}>
                        <FormControl>
                          <SelectTrigger className="w-full sm:w-80">
                            <SelectValue placeholder={isIncome ? 'Who received it?' : 'Who paid?'} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {payerOptions.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.displayName}
                              {p.isMe && ' (you)'}
                              {p.isGuest && ' · guest'}
                              {p.archived && ' (archived)'}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {payerId && !people.get(payerId)?.isMe && (
                        <FormDescription>
                          You are recording this on behalf of {nameOf(payerId)}. They will be notified.
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="gap-4">
                <div className="space-y-1.5">
                  <CardTitle className="text-base">{isIncome ? 'Shared with' : 'Split'}</CardTitle>
                  <CardDescription>{(isIncome ? INCOME_METHOD_HINTS : METHOD_HINTS)[method]}</CardDescription>
                </div>
                <div className="scrollbar-none -mx-6 overflow-x-auto px-6">
                  <div
                    role="radiogroup"
                    aria-label="Split method"
                    className="inline-flex min-w-full gap-1 rounded-lg bg-muted p-1 sm:min-w-0"
                  >
                    {SPLIT_METHODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={method === m}
                        onClick={() => form.setValue('splitMethod', m, { shouldDirty: true })}
                        className={cn(
                          'h-8 flex-1 rounded-md px-3 text-sm whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none',
                          method === m
                            ? 'bg-card font-medium text-foreground shadow-elev-1'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {SPLIT_METHOD_LABELS[m]}
                      </button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">
                    {includedCount} of {fields.length} selected
                  </span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => includeAll(true)}>
                    Select all
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => includeAll(false)}>
                    Clear
                  </Button>
                  {canAddGuests && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="ml-auto"
                      onClick={() => setGuestOpen(true)}
                    >
                      <UserPlus className="size-4" /> Add guest
                    </Button>
                  )}
                </div>

                <ul className="divide-y overflow-hidden rounded-xl border">
                  {fields.map((row, i) => {
                    const person = people.get(row.participantId);
                    const included = rows[i]?.included ?? false;
                    const share = preview.shares.get(row.participantId);
                    const error = field ? form.formState.errors.splits?.[i]?.[field]?.message : undefined;
                    return (
                      <li
                        key={row.id}
                        className={cn(
                          'flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 transition-colors',
                          included ? 'bg-card' : 'bg-muted/30',
                        )}
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                          <Checkbox
                            checked={included}
                            onCheckedChange={(checked) =>
                              form.setValue(`splits.${i}.included`, checked === true, { shouldDirty: true })
                            }
                            aria-label={`Include ${person?.displayName ?? 'person'}`}
                          />
                          <span
                            aria-hidden
                            className={cn(
                              'flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors',
                              included
                                ? person?.isMe
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-primary/10 text-primary'
                                : 'bg-muted text-muted-foreground',
                            )}
                          >
                            {initials(person?.displayName ?? '?')}
                          </span>
                          <span
                            className={cn(
                              'min-w-0 truncate text-sm font-medium',
                              !included && 'font-normal text-muted-foreground',
                            )}
                          >
                            {person?.displayName ?? 'Unknown'}
                            {person?.isMe && <span className="text-muted-foreground"> (you)</span>}
                          </span>
                          {person?.isGuest && <Badge variant="outline">Guest</Badge>}
                          {person?.archived && <Badge variant="secondary">Archived</Badge>}
                        </label>
                        {included && field && (
                          <div className="w-32 space-y-1">
                            <div className="relative">
                              {(method === 'exact' || method === 'adjustment') && (
                                <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs text-muted-foreground">
                                  {method === 'adjustment' ? '±' : currency.symbol}
                                </span>
                              )}
                              <Input
                                inputMode={method === 'adjustment' ? 'text' : 'decimal'}
                                autoComplete="off"
                                aria-label={`${SPLIT_METHOD_LABELS[method]} for ${person?.displayName ?? 'person'}`}
                                aria-invalid={Boolean(error)}
                                placeholder={method === 'shares' ? '1' : '0'}
                                className={cn(
                                  'h-8 text-right tabular-nums',
                                  (method === 'exact' || method === 'adjustment') && 'pl-7',
                                  method === 'percentage' && 'pr-6',
                                )}
                                maxLength={20}
                                {...form.register(`splits.${i}.${field}`)}
                              />
                              {method === 'percentage' && (
                                <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground">
                                  %
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                        <span className="money w-24 text-right text-sm font-semibold">
                          {included ? (share !== undefined ? money(share) : '—') : ''}
                        </span>
                        {error && <p className="w-full text-right text-xs text-destructive">{error}</p>}
                      </li>
                    );
                  })}
                </ul>

                {allocation && allocation.target > 0 && (
                  <ProgressMeter
                    value={allocation.total}
                    max={allocation.target}
                    label="Assigned so far"
                    valueLabel={allocation.label}
                    tone="status"
                    warnAt={101}
                  />
                )}

                <div
                  role="status"
                  className={cn(
                    'flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm',
                    preview.error
                      ? submitted
                        ? 'border-destructive/25 bg-destructive/10 text-destructive'
                        : 'border-transparent bg-muted text-muted-foreground'
                      : 'border-success/25 bg-success/10 text-foreground',
                  )}
                >
                  {preview.error ? (
                    <CircleAlert className="mt-0.5 size-4 shrink-0" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                  )}
                  <p>
                    {preview.error ??
                      `${money(amountMinor ?? 0)} ${isIncome ? 'shared' : 'split'} between ${includedCount} ${includedCount === 1 ? 'person' : 'people'}.`}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">More details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field: f }) => (
                    <FormItem>
                      <FormLabel>Description (optional)</FormLabel>
                      <FormControl>
                        <Textarea rows={2} maxLength={1000} {...f} value={f.value ?? ''} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field: f }) => (
                    <FormItem>
                      <FormLabel>Notes (optional)</FormLabel>
                      <FormControl>
                        <Textarea rows={3} maxLength={2000} {...f} value={f.value ?? ''} />
                      </FormControl>
                      <FormDescription>Visible to everyone in the workspace.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {mode === 'create' && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Receipts (optional)</p>
                    {files.length > 0 && (
                      <ul className="space-y-1.5">
                        {files.map((file, i) => (
                          <li
                            key={`${file.name}-${i}`}
                            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm"
                          >
                            <FileText className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">{file.name}</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7"
                              aria-label={`Remove ${file.name}`}
                              onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                            >
                              <X className="size-4" />
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={files.length >= MAX_RECEIPTS_PER_EXPENSE}
                      onClick={() => fileInput.current?.click()}
                    >
                      <Paperclip className="size-4" /> Attach receipts
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      Photos or PDFs, up to {MAX_RECEIPTS_PER_EXPENSE}. Large photos are compressed on your
                      device.
                    </p>
                    <input
                      ref={fileInput}
                      type="file"
                      multiple
                      accept={RECEIPT_MIME_TYPES.join(',')}
                      className="sr-only"
                      tabIndex={-1}
                      aria-hidden
                      onChange={(e) => {
                        addFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          </fieldset>

          <div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 flex items-center gap-2 rounded-xl border bg-card/95 p-2.5 pl-4 shadow-elev-3 backdrop-blur-md supports-[backdrop-filter]:bg-card/80 lg:bottom-4">
            <div className="min-w-0 flex-1" aria-live="polite">
              <p className="money truncate text-sm font-semibold">
                {amountMinor !== null && amountMinor > 0 ? money(amountMinor) : money(0)}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {uploadStatus ??
                  (preview.error
                    ? 'Split not ready'
                    : `${isIncome ? 'Income · shared' : 'Split'} ${includedCount} ${includedCount === 1 ? 'way' : 'ways'} · ${SPLIT_METHOD_LABELS[method]}`)}
              </p>
            </div>
            <Button asChild variant="ghost" className="shrink-0">
              <Link href={cancelHref}>Cancel</Link>
            </Button>
            <SubmitButton pending={pending} pendingLabel="Saving…" className="shrink-0">
              {mode === 'edit' ? 'Save changes' : isIncome ? 'Add income' : 'Add expense'}
            </SubmitButton>
          </div>
        </form>
      </Form>
      {canAddGuests && (
        <GuestDialog
          workspaceId={workspaceId}
          open={guestOpen}
          onOpenChange={setGuestOpen}
          onCreated={addPerson}
          onSelectExisting={addPerson}
        />
      )}
    </>
  );
}
