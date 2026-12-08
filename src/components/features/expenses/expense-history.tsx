import { formatMoney, minorToInput, type CurrencyFormat } from '@/lib/domain/money';
import { SPLIT_METHOD_LABELS, SPLIT_METHODS, type SplitMethod } from '@/lib/domain/splits';
import { formatDateTime, formatDay } from '@/lib/format/date';
import type { HistoryEntry } from '@/server/queries/expenses';
import type { Json } from '@/types/database';

type Lookups = {
  currency: CurrencyFormat;
  dateFormat: string;
  timeZone: string;
  myUserId: string;
  participants: Map<string, string>;
  categories: Map<string, string>;
  paymentMethods: Map<string, string>;
};

type Event = {
  key: string;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  summary: string;
  details: string[];
};

const FIELD_LABELS: Record<string, string> = {
  kind: 'Type',
  title: 'Title',
  amount_minor: 'Amount',
  expense_date: 'Date',
  category_id: 'Category',
  payment_method_id: 'Payment method',
  paid_by_participant_id: 'Paid by',
  split_method: 'Split method',
  description: 'Description',
  notes: 'Notes',
};

const str = (v: Json | undefined): string | null => (typeof v === 'string' ? v : null);
const num = (v: Json | undefined): number | null => (typeof v === 'number' ? v : null);

function fieldValue(field: string, value: Json | undefined, l: Lookups): string {
  if (value === null || value === undefined || value === '') return 'none';
  switch (field) {
    case 'kind':
      return value === 'income' ? 'Income' : 'Expense';
    case 'amount_minor': {
      const n = num(value);
      return n === null ? '—' : formatMoney(n, l.currency);
    }
    case 'expense_date':
      return formatDay(String(value), l.dateFormat);
    case 'category_id':
      return l.categories.get(String(value)) ?? 'a removed category';
    case 'payment_method_id':
      return l.paymentMethods.get(String(value)) ?? 'a removed method';
    case 'paid_by_participant_id':
      return l.participants.get(String(value)) ?? 'someone';
    case 'split_method':
      return (SPLIT_METHODS as readonly string[]).includes(String(value))
        ? SPLIT_METHOD_LABELS[value as SplitMethod]
        : String(value);
    default:
      return `“${String(value)}”`;
  }
}

function describeFieldChange(
  field: string,
  before: Json | undefined,
  after: Json | undefined,
  l: Lookups,
): string {
  const label = FIELD_LABELS[field] ?? field;
  if (field === 'description' || field === 'notes') {
    if (!before) return `${label} added`;
    if (!after) return `${label} removed`;
    return `${label} edited`;
  }
  return `${label}: ${fieldValue(field, before, l)} → ${fieldValue(field, after, l)}`;
}

function splitLine(row: Record<string, Json>, l: Lookups): string {
  const name = l.participants.get(str(row.participant_id) ?? '') ?? 'Someone';
  const share = num(row.share_minor);
  const extras: string[] = [];
  const pct = num(row.input_percent_bp);
  if (pct !== null) extras.push(`${minorToInput(pct)}%`);
  const shares = num(row.input_shares);
  if (shares !== null) extras.push(`${shares} ${shares === 1 ? 'share' : 'shares'}`);
  const adj = num(row.input_adjustment_minor);
  if (adj !== null && adj !== 0)
    extras.push(`${adj > 0 ? '+' : '−'}${formatMoney(Math.abs(adj), l.currency)}`);
  return `${name}: ${share === null ? '—' : formatMoney(share, l.currency)}${extras.length ? ` (${extras.join(', ')})` : ''}`;
}

/** Collapses audit rows written by one transaction (same timestamp and actor) into a single readable event. */
export function buildHistory(entries: HistoryEntry[], l: Lookups): Event[] {
  const groups = new Map<string, HistoryEntry[]>();
  for (const e of entries) {
    const key = `${e.createdAt}|${e.actorId ?? ''}`;
    const list = groups.get(key);
    if (list) list.push(e);
    else groups.set(key, [e]);
  }

  const events: Event[] = [];
  for (const [key, rows] of groups) {
    const first = rows[0];
    if (!first) continue;
    const expenseRows = rows.filter((r) => r.entityType === 'expenses');
    const splitInserts = rows
      .filter((r) => r.entityType === 'expense_splits' && r.action === 'insert' && r.newData)
      .map((r) => r.newData as Record<string, Json>)
      .sort((a, b) => (num(a.position) ?? 0) - (num(b.position) ?? 0));
    const splitsChanged = rows.some((r) => r.entityType === 'expense_splits');

    let summary = 'updated the expense';
    const details: string[] = [];
    const created = expenseRows.find((r) => r.action === 'insert');
    if (created?.newData) {
      const d = created.newData;
      const income = d.kind === 'income';
      summary = income ? 'added the income' : 'added the expense';
      details.push(
        `${fieldValue('amount_minor', d.amount_minor, l)} ${income ? 'received' : 'paid'} by ${fieldValue('paid_by_participant_id', d.paid_by_participant_id, l)}, ${income ? 'shared' : 'split'} ${fieldValue('split_method', d.split_method, l).toLowerCase()}`,
      );
    } else if (expenseRows.some((r) => r.action === 'soft_delete')) {
      summary = 'deleted the expense';
    } else if (expenseRows.some((r) => r.action === 'restore')) {
      summary = 'restored the expense';
    } else if (expenseRows.some((r) => r.action === 'delete')) {
      summary = 'permanently removed the expense';
    }

    if (!created) {
      for (const r of expenseRows.filter((x) => x.action === 'update')) {
        for (const field of Object.keys(FIELD_LABELS)) {
          if (r.newData && field in r.newData) {
            details.push(describeFieldChange(field, r.oldData?.[field], r.newData[field], l));
          }
        }
      }
      if (splitsChanged) details.push(splitInserts.length > 0 ? 'Split changed to:' : 'Split changed');
    }
    if (splitInserts.length > 0) {
      for (const s of splitInserts) details.push(`  ${splitLine(s, l)}`);
    }

    // Updates that only touched bookkeeping columns (e.g. updated_by) carry no visible change.
    if (summary === 'updated the expense' && details.length === 0) continue;
    events.push({
      key,
      createdAt: first.createdAt,
      actorId: first.actorId,
      actorName: first.actorName,
      summary,
      details,
    });
  }
  return events.reverse();
}

export function ExpenseHistory({ entries, lookups }: { entries: HistoryEntry[]; lookups: Lookups }) {
  const events = buildHistory(entries, lookups);
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">No history recorded yet.</p>;
  }
  return (
    <ol className="relative space-y-5 border-l pl-5">
      {events.map((e) => (
        <li key={e.key} className="relative">
          <span className="absolute top-1 -left-[1.6rem] flex size-3 items-center justify-center rounded-full border-2 border-background bg-primary" />
          <p className="text-sm">
            <span className="font-medium">
              {e.actorId === lookups.myUserId ? 'You' : (e.actorName ?? 'System')}
            </span>{' '}
            {e.summary}
          </p>
          <p className="text-xs text-muted-foreground">
            <time dateTime={e.createdAt}>
              {formatDateTime(e.createdAt, lookups.dateFormat, lookups.timeZone)}
            </time>
          </p>
          {e.details.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 text-sm text-muted-foreground">
              {e.details.map((d, i) => (
                <li key={i} className={d.startsWith('  ') ? 'pl-4' : undefined}>
                  {d.trim()}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}
