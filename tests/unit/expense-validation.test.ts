import { describe, expect, it } from 'vitest';
import {
  expenseFiltersToParams,
  expenseFormSchema,
  isValidIsoDate,
  parseExpenseFilters,
  parseSplitInput,
  type ExpenseFormValues,
  type SplitRowInput,
} from '@/lib/validation/expenses';
import {
  expenseValuesFrom,
  newExpenseValues,
  type FormParticipant,
} from '@/components/features/expenses/expense-form-values';
import type { ExpenseDetail } from '@/server/queries/expenses';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';
const CAT = '00000000-0000-4000-8000-0000000000c1';
const PM = '00000000-0000-4000-8000-0000000000d1';

const row = (participantId: string, patch: Partial<SplitRowInput> = {}): SplitRowInput => ({
  participantId,
  included: true,
  exact: '',
  percent: '',
  shares: '1',
  adjustment: '',
  ...patch,
});

const base = (patch: Partial<ExpenseFormValues> = {}): ExpenseFormValues => ({
  kind: 'expense',
  title: '  Dinner ',
  amount: '1,000.01',
  expenseDate: '2026-12-06',
  categoryId: CAT,
  paymentMethodId: '',
  paidByParticipantId: A,
  splitMethod: 'equal',
  description: ' ',
  notes: 'paid at the counter',
  splits: [row(A), row(B), row(C, { included: false })],
  ...patch,
});

const issues = (values: ExpenseFormValues) => {
  const result = expenseFormSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('expenseFormSchema', () => {
  it('produces the RPC payload with minor units and only included rows', () => {
    const payload = expenseFormSchema.parse(base());
    expect(payload).toEqual({
      kind: 'expense',
      title: 'Dinner',
      amount_minor: 100001,
      expense_date: '2026-12-06',
      category_id: CAT,
      payment_method_id: null,
      paid_by_participant_id: A,
      split_method: 'equal',
      description: null,
      notes: 'paid at the counter',
      splits: [{ participant_id: A }, { participant_id: B }],
    });
  });

  it('sends the method inputs for each split method', () => {
    const exact = expenseFormSchema.parse(
      base({
        amount: '100',
        splitMethod: 'exact',
        paymentMethodId: PM,
        splits: [row(A, { exact: '60.5' }), row(B, { exact: '39.50' })],
      }),
    );
    expect(exact.payment_method_id).toBe(PM);
    expect(exact.splits).toEqual([
      { participant_id: A, exact_minor: 6050 },
      { participant_id: B, exact_minor: 3950 },
    ]);

    const pct = expenseFormSchema.parse(
      base({
        splitMethod: 'percentage',
        splits: [row(A, { percent: '33.33%' }), row(B, { percent: '66.67' })],
      }),
    );
    expect(pct.splits).toEqual([
      { participant_id: A, percent_bp: 3333 },
      { participant_id: B, percent_bp: 6667 },
    ]);

    const shares = expenseFormSchema.parse(
      base({ splitMethod: 'shares', splits: [row(A, { shares: '1.5' }), row(B, { shares: '2' })] }),
    );
    expect(shares.splits).toEqual([
      { participant_id: A, shares_hundredths: 150 },
      { participant_id: B, shares_hundredths: 200 },
    ]);

    const adj = expenseFormSchema.parse(
      base({ amount: '100', splitMethod: 'adjustment', splits: [row(A, { adjustment: '-10' }), row(B)] }),
    );
    expect(adj.splits).toEqual([
      { participant_id: A, adjustment_minor: -1000 },
      { participant_id: B, adjustment_minor: 0 },
    ]);
  });

  it('reports field errors for the basics', () => {
    expect(
      issues(
        base({ title: ' ', amount: '0', expenseDate: '2026-02-30', categoryId: '', paidByParticipantId: '' }),
      ),
    ).toEqual([
      'title: Enter a title',
      'amount: Enter an amount greater than zero (up to 2 decimals)',
      'expenseDate: Choose a valid date',
      'categoryId: Choose a category',
      'paidByParticipantId: Choose who paid',
    ]);
    expect(issues(base({ amount: '10.005' }))).toEqual([
      'amount: Enter an amount greater than zero (up to 2 decimals)',
    ]);
    expect(issues(base({ expenseDate: '1999-12-31' }))).toEqual([
      'expenseDate: Choose a date between 2000 and 2100',
    ]);
  });

  it('income: category is optional and the payer is the receiver', () => {
    const payload = expenseFormSchema.parse(base({ kind: 'income', categoryId: '' }));
    expect(payload).toMatchObject({ kind: 'income', category_id: null, paid_by_participant_id: A });
    expect(issues(base({ kind: 'income', categoryId: '', paidByParticipantId: '' }))).toEqual([
      'paidByParticipantId: Choose who received the money',
    ]);
    expect(issues(base({ kind: 'other' as 'income' }))).toHaveLength(1);
  });

  it('puts invalid row inputs on the row field', () => {
    expect(
      issues(base({ splitMethod: 'shares', splits: [row(A, { shares: '0' }), row(B, { shares: '' })] })),
    ).toEqual([
      'splits.0.shares: Enter a number greater than 0 (up to 2 decimals)',
      'splits.1.shares: Enter shares',
    ]);
    // Excluded rows are not validated.
    expect(
      issues(
        base({
          splitMethod: 'exact',
          amount: '10',
          splits: [row(A, { exact: '10' }), row(B, { included: false, exact: 'x' })],
        }),
      ),
    ).toEqual([]);
  });

  it('rejects splits that do not add up', () => {
    const exact = issues(
      base({
        amount: '100',
        splitMethod: 'exact',
        splits: [row(A, { exact: '60' }), row(B, { exact: '30' })],
      }),
    );
    expect(exact).toHaveLength(1);
    expect(exact[0]).toMatch(/^splits: /);

    const pct = issues(
      base({ splitMethod: 'percentage', splits: [row(A, { percent: '50' }), row(B, { percent: '40' })] }),
    );
    expect(pct).toHaveLength(1);
    expect(pct[0]).toMatch(/^splits: /);

    expect(issues(base({ splits: [row(A, { included: false }), row(B, { included: false })] }))).toHaveLength(
      1,
    );
  });
});

describe('parseSplitInput', () => {
  it('treats blanks as zero except for shares', () => {
    expect(parseSplitInput('exact', row(A))).toEqual({ ok: true, value: 0 });
    expect(parseSplitInput('percentage', row(A))).toEqual({ ok: true, value: 0 });
    expect(parseSplitInput('adjustment', row(A))).toEqual({ ok: true, value: 0 });
    expect(parseSplitInput('shares', row(A, { shares: ' ' })).ok).toBe(false);
  });

  it('caps percentages at 100', () => {
    expect(parseSplitInput('percentage', row(A, { percent: '100' }))).toEqual({ ok: true, value: 10000 });
    expect(parseSplitInput('percentage', row(A, { percent: '100.01' })).ok).toBe(false);
  });
});

describe('isValidIsoDate', () => {
  it('validates real calendar dates only', () => {
    expect(isValidIsoDate('2028-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-1-01')).toBe(false);
  });
});

describe('parseExpenseFilters / expenseFiltersToParams', () => {
  it('ignores malformed values', () => {
    expect(
      parseExpenseFilters({
        q: ['  rent ', 'x'],
        category: 'nope',
        person: A,
        from: '2026-13-01',
        to: '2026-12-31',
        min: '10.5',
        max: '-1',
        sort: 'random',
        page: '0',
        deleted: 'true',
      }),
    ).toEqual({
      q: 'rent',
      type: null,
      category: null,
      person: A,
      method: null,
      from: null,
      to: '2026-12-31',
      min: 1050,
      max: null,
      sort: 'date_desc',
      page: 1,
      deleted: false,
    });
  });

  it('round-trips through URL params without the page', () => {
    const filters = parseExpenseFilters({
      q: 'cab',
      type: 'income',
      method: PM,
      min: '5',
      sort: 'amount_desc',
      page: '3',
      deleted: '1',
    });
    const params = expenseFiltersToParams(filters);
    expect(params.toString()).toBe(`q=cab&type=income&method=${PM}&min=5&sort=amount_desc&deleted=1`);
    expect(parseExpenseFilters({ type: 'transfer' }).type).toBeNull();
    expect(parseExpenseFilters(Object.fromEntries(params))).toEqual({ ...filters, page: 1 });
    expect(expenseFiltersToParams(parseExpenseFilters({})).size).toBe(0);
  });
});

describe('expense form defaults', () => {
  const people: FormParticipant[] = [
    { id: C, displayName: 'Zed (guest)', isGuest: true, isMe: false, archived: false },
    { id: B, displayName: 'Bea', isGuest: false, isMe: false, archived: true },
    { id: A, displayName: 'Me', isGuest: false, isMe: true, archived: false },
  ];

  it('new expense: paid by me, members ticked, guests listed unticked', () => {
    const values = newExpenseValues(people, A, '2026-12-06');
    expect(values.paidByParticipantId).toBe(A);
    expect(values.splits.map((r) => [r.participantId, r.included])).toEqual([
      [A, true],
      [C, false],
    ]);
  });

  it('duplicate drops archived people and inactive categories, and uses today', () => {
    const expense = {
      title: 'Rent',
      amountMinor: 3000000,
      expenseDate: '2026-11-01',
      categoryId: CAT,
      paymentMethodId: PM,
      paidByParticipantId: B,
      splitMethod: 'percentage',
      description: null,
      notes: null,
      splits: [
        {
          participantId: B,
          position: 0,
          shareMinor: 1500000,
          inputExactMinor: null,
          inputPercentBp: 5000,
          inputShares: null,
          inputAdjustmentMinor: null,
        },
        {
          participantId: A,
          position: 1,
          shareMinor: 1500000,
          inputExactMinor: null,
          inputPercentBp: 5000,
          inputShares: null,
          inputAdjustmentMinor: null,
        },
      ],
    } as unknown as ExpenseDetail;
    const options = {
      today: '2026-12-06',
      myParticipantId: A,
      isActiveCategory: () => false,
      isActivePaymentMethod: () => true,
    };

    const dup = expenseValuesFrom(expense, people, { ...options, duplicate: true });
    expect(dup).toMatchObject({
      expenseDate: '2026-12-06',
      categoryId: '',
      paymentMethodId: PM,
      paidByParticipantId: A,
    });
    expect(dup.splits.map((r) => [r.participantId, r.included, r.percent])).toEqual([
      [A, true, '50'],
      [C, false, ''],
    ]);

    const edit = expenseValuesFrom(expense, people, { ...options, duplicate: false });
    expect(edit).toMatchObject({
      expenseDate: '2026-11-01',
      categoryId: CAT,
      paidByParticipantId: B,
      amount: '30000',
    });
    expect(edit.splits.map((r) => r.participantId)).toEqual([B, A, C]);
  });
});
