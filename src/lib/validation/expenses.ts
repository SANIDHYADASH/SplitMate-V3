import { z } from 'zod';
import { minorToDecimal, minorToInput, parseMinor, parseSignedMinor } from '@/lib/domain/money';
import {
  computeSplit,
  FULL_PERCENT_BP,
  MAX_SHARES_HUNDREDTHS,
  MAX_SPLIT_PARTICIPANTS,
  SPLIT_METHODS,
  splitErrorMessage,
  type SplitEntry,
  type SplitMethod,
} from '@/lib/domain/splits';
import { uuidSchema } from '@/lib/validation/workspaces';

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

/** Field of the split row that holds the input for each method (equal has none). */
export const SPLIT_INPUT_FIELD = {
  equal: null,
  exact: 'exact',
  percentage: 'percent',
  shares: 'shares',
  adjustment: 'adjustment',
} as const satisfies Record<SplitMethod, string | null>;

const splitRowSchema = z.object({
  participantId: uuidSchema,
  included: z.boolean(),
  exact: z.string().max(24),
  percent: z.string().max(12),
  shares: z.string().max(16),
  adjustment: z.string().max(24),
});
export type SplitRowInput = z.input<typeof splitRowSchema>;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

type RowValue = { ok: true; value: number | null } | { ok: false; message: string };

/** Parses the method input of one row. Blank exact/percent/adjustment count as 0; shares are required. */
export function parseSplitInput(method: SplitMethod, row: SplitRowInput): RowValue {
  switch (method) {
    case 'equal':
      return { ok: true, value: null };
    case 'exact': {
      if (row.exact.trim() === '') return { ok: true, value: 0 };
      const v = parseMinor(row.exact);
      return v === null
        ? { ok: false, message: 'Enter an amount with up to 2 decimals' }
        : { ok: true, value: v };
    }
    case 'percentage': {
      const text = row.percent.trim().replace(/%$/, '');
      if (text === '') return { ok: true, value: 0 };
      const v = parseMinor(text, FULL_PERCENT_BP);
      return v === null
        ? { ok: false, message: 'Enter 0–100 with up to 2 decimals' }
        : { ok: true, value: v };
    }
    case 'shares': {
      if (row.shares.trim() === '') return { ok: false, message: 'Enter shares' };
      const v = parseMinor(row.shares, MAX_SHARES_HUNDREDTHS);
      return v === null || v < 1
        ? { ok: false, message: 'Enter a number greater than 0 (up to 2 decimals)' }
        : { ok: true, value: v };
    }
    case 'adjustment': {
      if (row.adjustment.trim() === '') return { ok: true, value: 0 };
      const v = parseSignedMinor(row.adjustment);
      return v === null
        ? { ok: false, message: 'Enter an amount with up to 2 decimals' }
        : { ok: true, value: v };
    }
  }
}

/** Split entries for the included rows (null when a row input is invalid). */
export function splitEntries(method: SplitMethod, rows: readonly SplitRowInput[]): SplitEntry[] | null {
  const entries: SplitEntry[] = [];
  for (const row of rows) {
    if (!row.included) continue;
    const parsed = parseSplitInput(method, row);
    if (!parsed.ok) return null;
    entries.push({
      participantId: row.participantId,
      exactMinor: method === 'exact' ? parsed.value : undefined,
      percentBp: method === 'percentage' ? parsed.value : undefined,
      sharesHundredths: method === 'shares' ? parsed.value : undefined,
      adjustmentMinor: method === 'adjustment' ? parsed.value : undefined,
    });
  }
  return entries;
}

/** An income entry is money one person received that belongs to the people in its split. */
export const ENTRY_KINDS = ['expense', 'income'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export type ExpensePayload = {
  kind: EntryKind;
  title: string;
  amount_minor: number;
  expense_date: string;
  category_id: string | null;
  payment_method_id: string | null;
  paid_by_participant_id: string;
  split_method: SplitMethod;
  description: string | null;
  notes: string | null;
  splits: Array<{
    participant_id: string;
    exact_minor?: number;
    percent_bp?: number;
    shares_hundredths?: number;
    adjustment_minor?: number;
  }>;
};

/**
 * Expense form (all inputs are strings as typed). The output is the payload of the
 * `create_expense` / `update_expense` RPCs, which re-validate everything.
 */
export const expenseFormSchema = z
  .object({
    kind: z.enum(ENTRY_KINDS),
    title: z.string().trim().min(1, 'Enter a title').max(120, 'Title must be at most 120 characters'),
    amount: z.string().max(24, 'Enter a valid amount'),
    expenseDate: z.string(),
    categoryId: uuidSchema.or(z.literal('')),
    paymentMethodId: uuidSchema.or(z.literal('')),
    paidByParticipantId: uuidSchema.or(z.literal('')),
    splitMethod: z.enum(SPLIT_METHODS, 'Choose how to split'),
    description: optionalText(1000, 'Description'),
    notes: optionalText(2000, 'Notes'),
    splits: z.array(splitRowSchema).max(MAX_SPLIT_PARTICIPANTS * 3),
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
    if (!isValidIsoDate(v.expenseDate)) {
      ctx.addIssue({ code: 'custom', path: ['expenseDate'], message: 'Choose a valid date' });
    } else if (v.expenseDate < '2000-01-01' || v.expenseDate > '2100-12-31') {
      ctx.addIssue({ code: 'custom', path: ['expenseDate'], message: 'Choose a date between 2000 and 2100' });
    }
    if (!v.categoryId && v.kind === 'expense') {
      ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Choose a category' });
    }
    if (!v.paidByParticipantId) {
      ctx.addIssue({
        code: 'custom',
        path: ['paidByParticipantId'],
        message: v.kind === 'income' ? 'Choose who received the money' : 'Choose who paid',
      });
    }

    const field = SPLIT_INPUT_FIELD[v.splitMethod];
    let rowsValid = true;
    v.splits.forEach((row, i) => {
      if (!row.included || !field) return;
      const parsed = parseSplitInput(v.splitMethod, row);
      if (!parsed.ok) {
        rowsValid = false;
        ctx.addIssue({ code: 'custom', path: ['splits', i, field], message: parsed.message });
      }
    });
    if (!rowsValid || amount === null || amount < 1) return;

    const entries = splitEntries(v.splitMethod, v.splits) ?? [];
    const result = computeSplit(amount, v.splitMethod, entries);
    if (!result.ok) {
      const error = result.error;
      const rowIndex =
        'participantId' in error ? v.splits.findIndex((r) => r.participantId === error.participantId) : -1;
      ctx.addIssue({
        code: 'custom',
        path: rowIndex >= 0 && field ? ['splits', rowIndex, field] : ['splits'],
        message: splitErrorMessage(error, minorToDecimal),
      });
    }
  })
  .transform((v): ExpensePayload => ({
    kind: v.kind,
    title: v.title,
    amount_minor: parseMinor(v.amount) ?? 0,
    expense_date: v.expenseDate,
    category_id: v.categoryId || null,
    payment_method_id: v.paymentMethodId || null,
    paid_by_participant_id: v.paidByParticipantId,
    split_method: v.splitMethod,
    description: v.description,
    notes: v.notes,
    splits: (splitEntries(v.splitMethod, v.splits) ?? []).map((e) => ({
      participant_id: e.participantId,
      ...(e.exactMinor != null && { exact_minor: e.exactMinor }),
      ...(e.percentBp != null && { percent_bp: e.percentBp }),
      ...(e.sharesHundredths != null && { shares_hundredths: e.sharesHundredths }),
      ...(e.adjustmentMinor != null && { adjustment_minor: e.adjustmentMinor }),
    })),
  }));
export type ExpenseFormValues = z.input<typeof expenseFormSchema>;

export const receiptSchema = z.object({
  path: z.string().max(300),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  sizeBytes: z
    .number()
    .int()
    .min(1)
    .max(10 * 1024 * 1024),
});

export const EXPENSE_SORTS = [
  'date_desc',
  'date_asc',
  'amount_desc',
  'amount_asc',
  'created_desc',
  'title_asc',
] as const;
export type ExpenseSort = (typeof EXPENSE_SORTS)[number];
export const EXPENSE_SORT_LABELS: Record<ExpenseSort, string> = {
  date_desc: 'Newest first',
  date_asc: 'Oldest first',
  amount_desc: 'Highest amount',
  amount_asc: 'Lowest amount',
  created_desc: 'Recently added',
  title_asc: 'Title A–Z',
};

export const EXPENSE_PAGE_SIZE = 25;

export type ExpenseFilters = {
  q: string;
  type: EntryKind | null;
  category: string | null;
  person: string | null;
  method: string | null;
  from: string | null;
  to: string | null;
  min: number | null;
  max: number | null;
  sort: ExpenseSort;
  page: number;
  deleted: boolean;
};

const first = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value) ?? '';
const uuidOrNull = (value: string) => (uuidSchema.safeParse(value).success ? value : null);
const dateOrNull = (value: string) => (isValidIsoDate(value) ? value : null);

/** Reads list filters from URL search params; anything malformed is ignored rather than rejected. */
export function parseExpenseFilters(params: Record<string, string | string[] | undefined>): ExpenseFilters {
  const sort = first(params.sort);
  const page = Number.parseInt(first(params.page), 10);
  const min = parseMinor(first(params.min));
  const max = parseMinor(first(params.max));
  const type = first(params.type);
  return {
    q: first(params.q).trim().slice(0, 100),
    type: (ENTRY_KINDS as readonly string[]).includes(type) ? (type as EntryKind) : null,
    category: uuidOrNull(first(params.category)),
    person: uuidOrNull(first(params.person)),
    method: uuidOrNull(first(params.method)),
    from: dateOrNull(first(params.from)),
    to: dateOrNull(first(params.to)),
    min,
    max,
    sort: (EXPENSE_SORTS as readonly string[]).includes(sort) ? (sort as ExpenseSort) : 'date_desc',
    page: Number.isSafeInteger(page) && page > 0 && page <= 10_000 ? page : 1,
    deleted: first(params.deleted) === '1',
  };
}

/** Inverse of parseExpenseFilters (page excluded); defaults are left out to keep URLs short. */
export function expenseFiltersToParams(filters: ExpenseFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.type) params.set('type', filters.type);
  if (filters.category) params.set('category', filters.category);
  if (filters.person) params.set('person', filters.person);
  if (filters.method) params.set('method', filters.method);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.min !== null) params.set('min', minorToInput(filters.min));
  if (filters.max !== null) params.set('max', minorToInput(filters.max));
  if (filters.sort !== 'date_desc') params.set('sort', filters.sort);
  if (filters.deleted) params.set('deleted', '1');
  return params;
}
