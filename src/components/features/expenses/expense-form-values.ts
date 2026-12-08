import { minorToInput } from '@/lib/domain/money';
import type { SplitMethod } from '@/lib/domain/splits';
import type { EntryKind, ExpenseFormValues, SplitRowInput } from '@/lib/validation/expenses';
import type { ExpenseDetail } from '@/server/queries/expenses';

export type FormParticipant = {
  id: string;
  displayName: string;
  isGuest: boolean;
  isMe: boolean;
  archived: boolean;
};

const emptyRow = (participantId: string, included: boolean): SplitRowInput => ({
  participantId,
  included,
  exact: '',
  percent: '',
  shares: '1',
  adjustment: '',
});

/** Me first, then members, then guests – each alphabetically. */
export function sortParticipants<T extends FormParticipant>(people: T[]): T[] {
  return [...people].sort(
    (a, b) =>
      Number(b.isMe) - Number(a.isMe) ||
      Number(a.isGuest) - Number(b.isGuest) ||
      a.displayName.localeCompare(b.displayName),
  );
}

/** Defaults for a new entry: paid (or received) by me, split equally between all active members. */
export function newExpenseValues(
  people: FormParticipant[],
  myParticipantId: string | null,
  today: string,
  kind: EntryKind = 'expense',
): ExpenseFormValues {
  return {
    kind,
    title: '',
    amount: '',
    expenseDate: today,
    categoryId: '',
    paymentMethodId: '',
    paidByParticipantId: myParticipantId ?? '',
    splitMethod: 'equal',
    description: '',
    notes: '',
    splits: sortParticipants(people.filter((p) => !p.archived)).map((p) => emptyRow(p.id, !p.isGuest)),
  };
}

function rowFromSplit(method: SplitMethod, s: ExpenseDetail['splits'][number]): SplitRowInput {
  const row = emptyRow(s.participantId, true);
  if (method === 'exact') row.exact = minorToInput(s.inputExactMinor ?? s.shareMinor);
  if (method === 'percentage' && s.inputPercentBp !== null) row.percent = minorToInput(s.inputPercentBp);
  if (method === 'shares' && s.inputShares !== null) row.shares = String(s.inputShares);
  if (method === 'adjustment')
    row.adjustment = s.inputAdjustmentMinor ? minorToInput(s.inputAdjustmentMinor) : '';
  return row;
}

/**
 * Values to edit (or duplicate) an existing expense. Split rows keep the stored order and inputs;
 * everyone else is listed unticked. Duplicates drop archived people/categories (they cannot be
 * used on new expenses) and use today's date.
 */
export function expenseValuesFrom(
  expense: ExpenseDetail,
  people: FormParticipant[],
  options: {
    duplicate: boolean;
    today: string;
    myParticipantId: string | null;
    isActiveCategory: (id: string) => boolean;
    isActivePaymentMethod: (id: string) => boolean;
  },
): ExpenseFormValues {
  const byId = new Map(people.map((p) => [p.id, p]));
  const usable = (id: string) => {
    const person = byId.get(id);
    return Boolean(person) && !(options.duplicate && person?.archived);
  };
  const splitRows = expense.splits
    .filter((s) => usable(s.participantId))
    .map((s) => rowFromSplit(expense.splitMethod, s));
  const inSplit = new Set(splitRows.map((r) => r.participantId));
  const others = sortParticipants(people.filter((p) => !p.archived && !inSplit.has(p.id))).map((p) =>
    emptyRow(p.id, false),
  );

  const paymentMethodId = expense.paymentMethodId ?? '';
  const categoryId = expense.categoryId ?? '';
  return {
    kind: expense.kind,
    title: expense.title,
    amount: minorToInput(expense.amountMinor),
    expenseDate: options.duplicate ? options.today : expense.expenseDate,
    categoryId:
      !categoryId || !options.duplicate || options.isActiveCategory(categoryId) ? categoryId : '',
    paymentMethodId:
      !paymentMethodId || !options.duplicate || options.isActivePaymentMethod(paymentMethodId)
        ? paymentMethodId
        : '',
    paidByParticipantId: usable(expense.paidByParticipantId)
      ? expense.paidByParticipantId
      : (options.myParticipantId ?? ''),
    splitMethod: expense.splitMethod,
    description: expense.description ?? '',
    notes: expense.notes ?? '',
    splits: [...splitRows, ...others],
  };
}
