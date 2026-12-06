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
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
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
import { settlementFormSchema, type SettlementFormValues } from '@/lib/validation/settlements';
import { recordSettlementAction, updateSettlementAction } from '@/server/actions/settlements';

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

  const defaults: SettlementFormValues = editing
    ? {
        fromParticipantId: editing.fromParticipantId,
        toParticipantId: editing.toParticipantId,
        amount: minorToInput(editing.amountMinor),
        settledOn: editing.settledOn,
        paymentMethodId: editing.paymentMethodId ?? '',
        notes: editing.notes ?? '',
      }
    : {
        fromParticipantId: prefill.fromParticipantId ?? people.find((p) => p.isMe)?.id ?? '',
        toParticipantId: prefill.toParticipantId ?? '',
        amount: minorToInput(prefill.amountMinor),
        settledOn: today,
        paymentMethodId: '',
        notes: '',
      };

  const form = useForm<SettlementFormValues, unknown, z.output<typeof settlementFormSchema>>({
    resolver: zodResolver(settlementFormSchema),
    defaultValues: defaults,
  });
  const [from, to, amountText] = useWatch({
    control: form.control,
    name: ['fromParticipantId', 'toParticipantId', 'amount'],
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
  const settleable = from && to && from !== to ? settleableAmount(baseNets, from, to) : null;
  const overpaying = settleable !== null && amount !== null && amount > settleable;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.displayName ?? 'Someone';

  // Archived people and methods are only offered when the edited settlement already uses them.
  const personOptions = people.filter(
    (p) =>
      !p.archived ||
      p.id === editing?.fromParticipantId ||
      p.id === editing?.toParticipantId ||
      p.id === from ||
      p.id === to,
  );
  const methodOptions = paymentMethods.filter((m) => !m.archived || m.id === editing?.paymentMethodId);

  const close = () => {
    setOpen(false);
    onClose();
  };

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    if (overpaying && !overpayConfirmed) {
      setFormError('Confirm the over-payment below, or lower the amount.');
      return;
    }
    const result = await run(() =>
      editing
        ? updateSettlementAction(editing.id, values, editing.updatedAt)
        : recordSettlementAction(workspaceId, values),
    );
    if (!result.ok) setFormError(applyActionErrors(result, form.setError));
    else close();
  });

  const personSelect = (
    name: 'fromParticipantId' | 'toParticipantId',
    label: string,
    placeholder: string,
  ) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field: f }) => (
        <FormItem className="min-w-0 flex-1">
          <FormLabel>{label}</FormLabel>
          <Select value={f.value ?? ''} onValueChange={f.onChange}>
            <FormControl>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={placeholder} />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {personOptions.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.displayName}
                  {p.isMe && ' (you)'}
                  {p.archived && ' (archived)'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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
              <DialogTitle>{editing ? 'Edit settlement' : 'Record a payment'}</DialogTitle>
              <DialogDescription>
                {editing
                  ? 'Correct the details of this payment. Everyone involved is notified.'
                  : 'Record money paid outside SplitMate to settle a balance, in full or in part.'}
              </DialogDescription>
            </DialogHeader>
            <FormAlert message={formError} />
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              {personSelect('fromParticipantId', 'Paid by', 'Who paid?')}
              <ArrowRight
                className="mx-auto hidden size-4 shrink-0 text-muted-foreground sm:mt-9 sm:block"
                aria-hidden
              />
              {personSelect('toParticipantId', 'Paid to', 'Who received it?')}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="amount"
                render={({ field: f }) => (
                  <FormItem>
                    <FormLabel>Amount</FormLabel>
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
                  {settleable === 0
                    ? `${nameOf(from!)} does not owe ${nameOf(to!)} anything right now.`
                    : `This is more than the ${formatMoney(settleable!, currency)} needed to settle up.`}
                </p>
                <p className="text-muted-foreground">
                  Recording it will leave {nameOf(to!)} owing money back.
                </p>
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
                {editing ? 'Save changes' : 'Record payment'}
              </SubmitButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
