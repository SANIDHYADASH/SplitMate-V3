'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { ArrowRight, HandCoins, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { AppIcon } from '@/components/shared/app-icon';
import { FormAlert } from '@/components/shared/form-alert';
import { SubmitButton } from '@/components/shared/submit-button';
import { useServerAction } from '@/hooks/use-server-action';
import { settleableAmount } from '@/lib/domain/balances';
import { formatMoney, minorToInput, parseMinor, type CurrencyFormat } from '@/lib/domain/money';
import { applyActionErrors } from '@/lib/forms';
import { cn } from '@/lib/utils';
import {
  settlementBatchFormSchema,
  type SettlementBatchFormValues,
  type SettlementFormValues,
} from '@/lib/validation/settlements';
import { recordSettlementsAction, updateSettlementAction } from '@/server/actions/settlements';

export type SettlePerson = { id: string; displayName: string; isMe: boolean; archived: boolean };
export type SettleMethod = { id: string; name: string; icon: string; archived: boolean };

/** Existing settlement being edited. */
export type EditableSettlement = {
  id: string;
  updatedAt: string;
  fromParticipantId: string;
  toParticipantId: string;
  amountMinor: number;
  settledOn: string;
  paymentMethodId: string | null;
  notes: string | null;
};

type Prefill = { fromParticipantId?: string; toParticipantId?: string; amountMinor?: number };
type Target = { kind: 'new'; prefill: Prefill } | { kind: 'edit'; settlement: EditableSettlement };

type Ctx = { open: (target: Target) => void };
const SettleUpContext = createContext<Ctx | null>(null);

const NONE = '__none__';

type Side = 'fromParticipantIds' | 'toParticipantIds';
const SINGLE_FIELD: Record<string, Side> = {
  fromParticipantId: 'fromParticipantIds',
  toParticipantId: 'toParticipantIds',
};

/**
 * Holds the settle-up dialog once per page; `SettleUpButton`s open it pre-filled (suggestions)
 * or with an existing settlement (edit).
 */
export function SettleUpProvider({
  workspaceId,
  people,
  paymentMethods,
  nets,
  currency,
  today,
  children,
}: {
  workspaceId: string;
  people: SettlePerson[];
  paymentMethods: SettleMethod[];
  /** Current net balance per participant id (minor units). */
  nets: Record<string, number>;
  currency: CurrencyFormat & { symbol: string };
  today: string;
  children: React.ReactNode;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  const [version, setVersion] = useState(0);
  const ctx = useMemo<Ctx>(
    () => ({
      open: (t) => {
        setTarget(t);
        setVersion((v) => v + 1);
      },
    }),
    [],
  );
  return (
    <SettleUpContext.Provider value={ctx}>
      {children}
      {target && (
        <SettlementDialog
          key={version}
          workspaceId={workspaceId}
          target={target}
          people={people}
          paymentMethods={paymentMethods}
          nets={nets}
          currency={currency}
          today={today}
          onClose={() => setTarget(null)}
        />
      )}
    </SettleUpContext.Provider>
  );
}

export function useSettleUp(): Ctx {
  const ctx = useContext(SettleUpContext);
  if (!ctx) throw new Error('useSettleUp must be used inside SettleUpProvider');
  return ctx;
}

export function SettleUpButton({
  prefill = {},
  children,
  ...props
}: { prefill?: Prefill } & Omit<React.ComponentProps<typeof Button>, 'onClick'>) {
  const { open } = useSettleUp();
  return (
    <Button {...props} onClick={() => open({ kind: 'new', prefill })}>
      {children}
    </Button>
  );
}

function SettlementDialog({
  workspaceId,
  target,
  people,
  paymentMethods,
  nets,
  currency,
  today,
  onClose,
}: {
  workspaceId: string;
  target: Target;
  people: SettlePerson[];
  paymentMethods: SettleMethod[];
  nets: Record<string, number>;
  currency: CurrencyFormat & { symbol: string };
  today: string;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [overpayConfirmed, setOverpayConfirmed] = useState(false);
  const { pending, run } = useServerAction();
  const editing = target.kind === 'edit' ? target.settlement : null;
  const prefill = target.kind === 'new' ? target.prefill : {};

  const defaults: SettlementBatchFormValues = editing
    ? {
        fromParticipantIds: [editing.fromParticipantId],
        toParticipantIds: [editing.toParticipantId],
        amount: minorToInput(editing.amountMinor),
        settledOn: editing.settledOn,
        paymentMethodId: editing.paymentMethodId ?? '',
        notes: editing.notes ?? '',
      }
    : {
        fromParticipantIds: [prefill.fromParticipantId ?? people.find((p) => p.isMe)?.id].filter(
          (id): id is string => Boolean(id),
        ),
        toParticipantIds: prefill.toParticipantId ? [prefill.toParticipantId] : [],
        amount: minorToInput(prefill.amountMinor),
        settledOn: today,
        paymentMethodId: '',
        notes: '',
      };

  const form = useForm<SettlementBatchFormValues, unknown, z.output<typeof settlementBatchFormSchema>>({
    resolver: zodResolver(settlementBatchFormSchema),
    defaultValues: defaults,
  });
  const [fromIds, toIds, amountText] = useWatch({
    control: form.control,
    name: ['fromParticipantIds', 'toParticipantIds', 'amount'],
  });

  // Balances without the settlement being edited, so its own amount is not counted twice.
  const baseNets = useMemo(() => {
    const map = new Map(Object.entries(nets));
    if (editing) {
      map.set(editing.fromParticipantId, (map.get(editing.fromParticipantId) ?? 0) - editing.amountMinor);
      map.set(editing.toParticipantId, (map.get(editing.toParticipantId) ?? 0) + editing.amountMinor);
    }
    return map;
  }, [nets, editing]);

  const amount = parseMinor(amountText ?? '');
  const pairs = useMemo(
    () => fromIds.flatMap((from) => toIds.filter((to) => to !== from).map((to) => ({ from, to }))),
    [fromIds, toIds],
  );
  const single = pairs.length === 1 ? pairs[0]! : null;
  const settleable = single ? settleableAmount(baseNets, single.from, single.to) : null;
  // Applied in order, so several payments to one person don't each count the full amount they are owed.
  const overpaid = useMemo(() => {
    if (amount === null) return [];
    const running = new Map(baseNets);
    return pairs.flatMap(({ from, to }) => {
      const max = settleableAmount(running, from, to);
      running.set(from, (running.get(from) ?? 0) + amount);
      running.set(to, (running.get(to) ?? 0) - amount);
      return amount > max ? [{ from, to, max }] : [];
    });
  }, [pairs, amount, baseNets]);
  const overpaying = overpaid.length > 0;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.displayName ?? 'Someone';

  // Archived people and methods are only offered when the edited settlement already uses them.
  const personOptions = people.filter(
    (p) =>
      !p.archived ||
      p.id === editing?.fromParticipantId ||
      p.id === editing?.toParticipantId ||
      fromIds.includes(p.id) ||
      toIds.includes(p.id),
  );
  const methodOptions = paymentMethods.filter((m) => !m.archived || m.id === editing?.paymentMethodId);

  const close = () => {
    setOpen(false);
    onClose();
  };

  // A person is on one side only. New payments may have several people on one side; edits have one each.
  const toggle = (side: Side, id: string) => {
    const other: Side = side === 'fromParticipantIds' ? 'toParticipantIds' : 'fromParticipantIds';
    const current = form.getValues(side);
    const otherIds = form.getValues(other);
    let next: string[];
    if (current.includes(id)) next = current.filter((x) => x !== id);
    else if (editing || otherIds.length > 1) next = [id];
    else next = [...current, id];
    form.setValue(side, next, { shouldValidate: form.formState.isSubmitted });
    if (otherIds.includes(id)) {
      form.setValue(
        other,
        otherIds.filter((x) => x !== id),
        { shouldValidate: form.formState.isSubmitted },
      );
    }
  };

  // Actions re-validate the raw input, so send the values as typed.
  const onSubmit = form.handleSubmit(async () => {
    setFormError(null);
    if (overpaying && !overpayConfirmed) {
      setFormError('Confirm the over-payment below, or lower the amount.');
      return;
    }
    const raw = form.getValues();
    if (editing) {
      const input: SettlementFormValues = {
        fromParticipantId: raw.fromParticipantIds[0] ?? '',
        toParticipantId: raw.toParticipantIds[0] ?? '',
        amount: raw.amount,
        settledOn: raw.settledOn,
        paymentMethodId: raw.paymentMethodId,
        notes: raw.notes,
      };
      const result = await run(() => updateSettlementAction(editing.id, input, editing.updatedAt));
      if (!result.ok) {
        const fieldErrors = Object.fromEntries(
          Object.entries(result.fieldErrors ?? {}).map(([k, v]) => [SINGLE_FIELD[k] ?? k, v]),
        );
        setFormError(applyActionErrors({ ...result, fieldErrors }, form.setError));
      } else close();
      return;
    }
    const result = await run(() => recordSettlementsAction(workspaceId, raw));
    if (!result.ok) setFormError(applyActionErrors(result, form.setError));
    else close();
  });

  const personPicker = (side: Side, label: string, description: string) => (
    <FormField
      control={form.control}
      name={side}
      render={({ field: f }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <div role="group" aria-label={label} className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
            {personOptions.map((p) => {
              const on = f.value.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(side, p.id)}
                  className={cn(
                    'inline-flex min-h-8 items-center rounded-full border px-3 py-1 text-sm transition-colors',
                    on ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted',
                  )}
                >
                  {p.displayName}
                  {p.isMe && ' (you)'}
                  {p.archived && ' (archived)'}
                </button>
              );
            })}
          </div>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && !next && close()}>
      <DialogContent>
        <Form {...form}>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>
                {editing
                  ? 'Edit settlement'
                  : pairs.length > 1
                    ? `Record ${pairs.length} payments`
                    : 'Record a payment'}
              </DialogTitle>
              <DialogDescription>
                {editing
                  ? 'Correct the details of this payment. Everyone involved is notified.'
                  : 'Record money paid outside SplitMate to settle a balance, in full or in part.'}
              </DialogDescription>
            </DialogHeader>
            <FormAlert message={formError} />
            {personPicker('fromParticipantIds', 'Paid by', '')}
            {personPicker(
              'toParticipantIds',
              'Paid to',
              editing ? '' : 'Choose several people on one side to record one payment for each.',
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="amount"
                render={({ field: f }) => (
                  <FormItem>
                    <FormLabel>{pairs.length > 1 ? 'Amount each' : 'Amount'}</FormLabel>
                    <div className="relative">
                      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-medium text-muted-foreground">
                        {currency.symbol}
                      </span>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder="0.00"
                          className="money pl-9 font-semibold"
                          maxLength={20}
                          {...f}
                        />
                      </FormControl>
                    </div>
                    {pairs.length > 1 && amount !== null && amount > 0 && (
                      <FormDescription>
                        {pairs.length} payments · {formatMoney(amount * pairs.length, currency)} in total
                      </FormDescription>
                    )}
                    {settleable !== null && settleable > 0 && amount !== settleable && (
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="h-auto p-0 text-xs"
                        onClick={() =>
                          form.setValue('amount', minorToInput(settleable), { shouldValidate: true })
                        }
                      >
                        Settle in full: {formatMoney(settleable, currency)}
                      </Button>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="settledOn"
                render={({ field: f }) => (
                  <FormItem>
                    <FormLabel>Date</FormLabel>
                    <FormControl>
                      <Input type="date" min="2000-01-01" max="2100-12-31" {...f} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            {overpaying && (
              <div
                role="alert"
                className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm"
              >
                <p className="flex items-start gap-2 font-medium">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                  {single
                    ? settleable === 0
                      ? `${nameOf(single.from)} does not owe ${nameOf(single.to)} anything right now.`
                      : `This is more than the ${formatMoney(settleable!, currency)} needed to settle up.`
                    : 'Some of these payments are more than needed to settle up.'}
                </p>
                {single ? (
                  <p className="text-muted-foreground">
                    Recording it will leave {nameOf(single.to)} owing money back.
                  </p>
                ) : (
                  <ul className="space-y-0.5 text-muted-foreground">
                    {overpaid.map((o) => (
                      <li key={`${o.from}>${o.to}`} className="flex flex-wrap items-center gap-1">
                        {nameOf(o.from)}
                        <ArrowRight className="size-3" aria-label="pays" />
                        {nameOf(o.to)}:{' '}
                        {o.max > 0 ? `${formatMoney(o.max, currency)} settles up` : 'nothing owed'}
                      </li>
                    ))}
                  </ul>
                )}
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={overpayConfirmed}
                    onCheckedChange={(v) => setOverpayConfirmed(v === true)}
                  />
                  Record the over-payment anyway
                </label>
              </div>
            )}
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
                      {methodOptions.map((m) => (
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
              name="notes"
              render={({ field: f }) => (
                <FormItem>
                  <FormLabel>Notes (optional)</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={500} {...f} value={f.value ?? ''} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={pending}>
                Cancel
              </Button>
              <SubmitButton pending={pending}>
                <HandCoins className="size-4" />
                {editing
                  ? 'Save changes'
                  : pairs.length > 1
                    ? `Record ${pairs.length} payments`
                    : 'Record payment'}
              </SubmitButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
