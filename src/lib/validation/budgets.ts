import { z } from 'zod';
import { parseMinor } from '@/lib/domain/money';
import type { BudgetPeriod } from '@/lib/domain/budgets';
import { isValidIsoDate } from '@/lib/validation/expenses';
import { uuidSchema } from '@/lib/validation/workspaces';

export const BUDGET_PERIODS = ['weekly', 'monthly', 'yearly', 'custom'] as const satisfies readonly BudgetPeriod[];
/** Alert levels offered in the form (the database accepts any whole 1–100). */
export const THRESHOLD_CHOICES = [25, 50, 75, 80, 90, 100] as const;

export type BudgetPayload = {
  name: string;
  description: string | null;
  amount_minor: number;
  period: BudgetPeriod;
  start_date: string;
  end_date: string | null;
  is_recurring: boolean;
  alert_thresholds: number[];
  notify: boolean;
  category_ids: string[];
};

/** Budget form (inputs as typed). `create_budget` / `update_budget` re-validate everything. */
export const budgetFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a budget name').max(80, 'Use at most 80 characters'),
    description: z
      .string()
      .trim()
      .max(500, 'Use at most 500 characters')
      .nullish()
      .transform((v) => (v ? v : null)),
    amount: z.string().max(24, 'Enter a valid amount'),
    period: z.enum(BUDGET_PERIODS, { message: 'Choose a budget period' }),
    startDate: z.string(),
    endDate: z.string(),
    isRecurring: z.boolean(),
    thresholds: z
      .array(z.number().int().min(1).max(100))
      .min(1, 'Choose at least one alert level')
      .max(10, 'Choose at most 10 alert levels'),
    notify: z.boolean(),
    categoryIds: z.array(uuidSchema).max(50, 'Choose at most 50 categories'),
  })
  .superRefine((v, ctx) => {
    const amount = parseMinor(v.amount);
    if (amount === null || amount < 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'Enter an amount greater than zero (up to 2 decimals)',
      });
    }
    const validDate = (field: 'startDate' | 'endDate') => {
      const value = v[field];
      if (!isValidIsoDate(value)) {
        ctx.addIssue({ code: 'custom', path: [field], message: 'Choose a valid date' });
        return false;
      }
      if (value < '2000-01-01' || value > '2100-12-31') {
        ctx.addIssue({ code: 'custom', path: [field], message: 'Choose a date between 2000 and 2100' });
        return false;
      }
      return true;
    };
    const startOk = validDate('startDate');
    if (v.period === 'custom' && validDate('endDate') && startOk && v.endDate < v.startDate) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'The end date must be on or after the start date' });
    }
  })
  .transform(
    (v): BudgetPayload => ({
      name: v.name,
      description: v.description,
      amount_minor: parseMinor(v.amount) ?? 0,
      period: v.period,
      start_date: v.startDate,
      end_date: v.period === 'custom' ? v.endDate : null,
      is_recurring: v.period === 'custom' ? false : v.isRecurring,
      alert_thresholds: [...new Set(v.thresholds)].sort((a, b) => a - b),
      notify: v.notify,
      category_ids: [...new Set(v.categoryIds)],
    }),
  );
export type BudgetFormValues = z.input<typeof budgetFormSchema>;

/** Where a new budget belongs: a workspace budget, or a personal one optionally limited to a workspace. */
export const budgetTargetSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('workspace'), workspaceId: uuidSchema }),
  z.object({ scope: z.literal('personal'), workspaceId: uuidSchema.nullable() }),
]);
export type BudgetTarget = z.infer<typeof budgetTargetSchema>;
