'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { AppIcon } from '@/components/shared/app-icon';
import { FormAlert } from '@/components/shared/form-alert';
import { SubmitButton } from '@/components/shared/submit-button';
import { useServerAction } from '@/hooks/use-server-action';
import { DEFAULT_ALERT_THRESHOLDS, PERIOD_LABELS, type BudgetPeriod } from '@/lib/domain/budgets';
import { minorToInput } from '@/lib/domain/money';
import { applyActionErrors } from '@/lib/forms';
import { cn } from '@/lib/utils';
import {
  BUDGET_PERIODS,
  THRESHOLD_CHOICES,
  budgetFormSchema,
  type BudgetFormValues,
  type BudgetTarget,
} from '@/lib/validation/budgets';
import { createBudgetAction, updateBudgetAction } from '@/server/actions/budgets';

export type BudgetCategoryOption = {
  id: string;
  name: string;
  icon: string;
  color: string;
  archived: boolean;
};
export type BudgetWorkspaceOption = {
  id: string;
  name: string;
  currencySymbol: string;
  categories: BudgetCategoryOption[];
};

/** Existing budget being edited (scope and workspace are fixed after creation). */
export type EditableBudget = {
  id: string;
  scope: 'workspace' | 'personal';
  workspaceId: string | null;
  updatedAt: string;
  name: string;
  description: string | null;
  amountMinor: number;
  period: BudgetPeriod;
  startDate: string;
  endDate: string | null;
  isRecurring: boolean;
  alertThresholds: number[];
  notify: boolean;
  categoryIds: string[];
};

type Mode =
  | {
      kind: 'create';
      /** Scopes the user may pick from (first is the default). */
      scopes: Array<'workspace' | 'personal'>;
      /** Fixed workspace (workspace pages) – otherwise personal budgets may pick one or none. */
      workspaceId?: string;
    }
  | { kind: 'edit'; budget: EditableBudget };

const ALL = '__all__';
const SCOPE_LABELS = { workspace: 'Whole workspace', personal: 'Just my share' } as const;

export function BudgetFormDialog({
  mode,
  workspaces,
  personalCurrencySymbol,
  today,
  trigger,
}: {
  mode: Mode;
  /** Workspaces the budget can belong to, with their categories. */
  workspaces: BudgetWorkspaceOption[];
  /** Currency symbol for personal budgets that span every workspace. */
  personalCurrencySymbol: string;
  today: string;
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setVersion((v) => v + 1);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        {open && (
          <BudgetForm
            key={version}
            mode={mode}
            workspaces={workspaces}
            personalCurrencySymbol={personalCurrencySymbol}
            today={today}
            onDone={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function BudgetForm({
  mode,
  workspaces,
  personalCurrencySymbol,
  today,
  onDone,
}: {
  mode: Mode;
  workspaces: BudgetWorkspaceOption[];
  personalCurrencySymbol: string;
  today: string;
  onDone: () => void;
}) {
  const router = useRouter();
  const editing = mode.kind === 'edit' ? mode.budget : null;
  const [scope, setScope] = useState<'workspace' | 'personal'>(
    editing ? editing.scope : mode.kind === 'create' ? (mode.scopes[0] ?? 'personal') : 'personal',
  );
  const [workspaceId, setWorkspaceId] = useState<string | null>(
    editing ? editing.workspaceId : mode.kind === 'create' ? (mode.workspaceId ?? null) : null,
  );
  const [formError, setFormError] = useState<string | null>(null);
  const { pending, run } = useServerAction();

  const workspace = workspaces.find((w) => w.id === workspaceId) ?? null;
  const symbol = workspace?.currencySymbol ?? personalCurrencySymbol;

  const defaults: BudgetFormValues = editing
    ? {
        name: editing.name,
        description: editing.description ?? '',
        amount: minorToInput(editing.amountMinor),
        period: editing.period,
        startDate: editing.startDate,
        endDate: editing.endDate ?? '',
        isRecurring: editing.isRecurring,
        thresholds: editing.alertThresholds,
        notify: editing.notify,
        categoryIds: editing.categoryIds,
      }
    : {
        name: '',
        description: '',
        amount: '',
        period: 'monthly',
        startDate: `${today.slice(0, 7)}-01`,
        endDate: '',
        isRecurring: true,
        thresholds: [...DEFAULT_ALERT_THRESHOLDS],
        notify: true,
        categoryIds: [],
      };

  const form = useForm<BudgetFormValues, unknown, z.output<typeof budgetFormSchema>>({
    resolver: zodResolver(budgetFormSchema),
    defaultValues: defaults,
  });
  const [period, selectedCategories] = useWatch({ control: form.control, name: ['period', 'categoryIds'] });

  // Archived categories stay visible only when the budget already uses them.
  const categories = (workspace?.categories ?? []).filter(
    (c) => !c.archived || editing?.categoryIds.includes(c.id),
  );

  // Actions re-validate the raw input, so send the values as typed.
  const onSubmit = form.handleSubmit(async () => {
    const values = form.getValues();
    setFormError(null);
    if (editing) {
      const result = await run(() => updateBudgetAction(editing.id, values, editing.updatedAt));
      if (!result.ok) setFormError(applyActionErrors(result, form.setError));
      else onDone();
      return;
    }
    const target: BudgetTarget =
      scope === 'workspace' ? { scope, workspaceId: workspaceId ?? '' } : { scope, workspaceId };
    const result = await run(() => createBudgetAction(target, values));
    if (!result.ok) {
      setFormError(applyActionErrors(result, form.setError));
      return;
    }
    onDone();
    router.push(
      target.scope === 'workspace'
        ? `/w/${target.workspaceId}/budgets/${result.data.id}`
        : `/budgets/${result.data.id}`,
    );
  });

  const scopeChoices = mode.kind === 'create' ? mode.scopes : [];
  const canPickWorkspace = mode.kind === 'create' && !mode.workspaceId && scope === 'personal';

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit budget' : 'New budget'}</DialogTitle>
          <DialogDescription>
            {scope === 'workspace'
              ? 'Counts the full amount of every expense in this workspace. Everyone in the workspace sees it.'
              : 'Counts only your own share of expenses. Only you can see it.'}
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={formError} />

        {scopeChoices.length > 1 && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">What should it track?</legend>
            <div className="grid grid-cols-2 gap-2">
              {scopeChoices.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setScope(s)}
                  aria-pressed={scope === s}
                  className={cn(
                    'rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                    scope === s ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-muted',
                  )}
                >
                  {SCOPE_LABELS[s]}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {canPickWorkspace && (
          <div className="space-y-2">
            <Label htmlFor="budget-workspace">Workspaces</Label>
            <Select
              value={workspaceId ?? ALL}
              onValueChange={(v) => {
                setWorkspaceId(v === ALL ? null : v);
                form.setValue('categoryIds', []);
              }}
            >
              <SelectTrigger id="budget-workspace" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All my workspaces</SelectItem>
                {workspaces.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Limit the budget to one workspace to filter by category. Budgets across workspaces add amounts
              as-is, without currency conversion.
            </p>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="name"
            render={({ field: f }) => (
              <FormItem>
                <FormLabel>Name</FormLabel>
                <FormControl>
                  <Input placeholder="Groceries" maxLength={80} autoComplete="off" {...f} />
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
                <FormLabel>Amount per period</FormLabel>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-medium text-muted-foreground">
                    {symbol}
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
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="period"
            render={({ field: f }) => (
              <FormItem>
                <FormLabel>Period</FormLabel>
                <Select value={f.value} onValueChange={f.onChange}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {BUDGET_PERIODS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {PERIOD_LABELS[p]}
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
            name="startDate"
            render={({ field: f }) => (
              <FormItem>
                <FormLabel>{period === 'custom' ? 'From' : 'Starts on'}</FormLabel>
                <FormControl>
                  <Input type="date" min="2000-01-01" max="2100-12-31" {...f} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {period === 'custom' ? (
          <FormField
            control={form.control}
            name="endDate"
            render={({ field: f }) => (
              <FormItem>
                <FormLabel>To</FormLabel>
                <FormControl>
                  <Input type="date" min="2000-01-01" max="2100-12-31" {...f} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        ) : (
          <FormField
            control={form.control}
            name="isRecurring"
            render={({ field: f }) => (
              <FormItem className="flex items-center justify-between gap-4 rounded-lg border p-3">
                <div className="space-y-0.5">
                  <FormLabel>
                    Repeat every {period === 'weekly' ? 'week' : period === 'monthly' ? 'month' : 'year'}
                  </FormLabel>
                  <FormDescription>
                    {f.value
                      ? period === 'weekly'
                        ? 'Resets every Monday.'
                        : period === 'monthly'
                          ? 'Resets on the 1st of each month.'
                          : 'Resets every 1 January.'
                      : 'Runs once, for one period from the start date.'}
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch checked={f.value} onCheckedChange={f.onChange} />
                </FormControl>
              </FormItem>
            )}
          />
        )}

        {workspace && (
          <FormField
            control={form.control}
            name="categoryIds"
            render={() => (
              <FormItem>
                <FormLabel>Categories</FormLabel>
                <FormDescription>
                  {selectedCategories?.length
                    ? `${selectedCategories.length} selected.`
                    : 'None selected: all categories count.'}
                </FormDescription>
                <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                  {categories.map((c) => {
                    const on = selectedCategories?.includes(c.id) ?? false;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          form.setValue(
                            'categoryIds',
                            on
                              ? (selectedCategories ?? []).filter((id) => id !== c.id)
                              : [...(selectedCategories ?? []), c.id],
                            { shouldValidate: true },
                          )
                        }
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors',
                          on ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted',
                        )}
                      >
                        <span style={{ color: c.color }}>
                          <AppIcon name={c.icon} className="size-3.5" />
                        </span>
                        {c.name}
                        {c.archived && ' (archived)'}
                      </button>
                    );
                  })}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        <FormField
          control={form.control}
          name="thresholds"
          render={({ field: f }) => (
            <FormItem>
              <FormLabel>Alert me at</FormLabel>
              <div className="flex flex-wrap gap-3">
                {[...new Set([...THRESHOLD_CHOICES, ...f.value])]
                  .sort((a, b) => a - b)
                  .map((t) => (
                    <label key={t} className="flex items-center gap-1.5 text-sm">
                      <Checkbox
                        checked={f.value.includes(t)}
                        onCheckedChange={(v) =>
                          f.onChange(v === true ? [...f.value, t] : f.value.filter((x) => x !== t))
                        }
                      />
                      {t}%
                    </label>
                  ))}
              </div>
              <FormDescription>You are also alerted once when spending goes over the budget.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="notify"
          render={({ field: f }) => (
            <FormItem className="flex items-center justify-between gap-4 rounded-lg border p-3">
              <div className="space-y-0.5">
                <FormLabel>Send notifications</FormLabel>
                <FormDescription>
                  {scope === 'workspace'
                    ? 'Notify every member when an alert level is reached.'
                    : 'Notify you when an alert level is reached.'}
                </FormDescription>
              </div>
              <FormControl>
                <Switch checked={f.value} onCheckedChange={f.onChange} />
              </FormControl>
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="description"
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
          <Button type="button" variant="outline" onClick={onDone} disabled={pending}>
            Cancel
          </Button>
          <SubmitButton pending={pending}>
            <Target className="size-4" />
            {editing ? 'Save changes' : 'Create budget'}
          </SubmitButton>
        </DialogFooter>
      </form>
    </Form>
  );
}
