import { describe, expect, it } from 'vitest';
import { buildHistory } from '@/components/features/expenses/expense-history';
import type { HistoryEntry } from '@/server/queries/expenses';

const ME = 'user-me';
const T1 = '2026-12-06T10:00:00.000Z';
const T2 = '2026-12-06T11:00:00.000Z';
const T3 = '2026-12-06T12:00:00.000Z';

const lookups = {
  currency: { code: 'INR', locale: 'en-IN' },
  dateFormat: 'dd MMM yyyy',
  timeZone: 'Asia/Kolkata',
  myUserId: ME,
  participants: new Map([
    ['pa', 'Asha'],
    ['pb', 'Bala'],
  ]),
  categories: new Map([
    ['c1', 'Food'],
    ['c2', 'Travel'],
  ]),
  paymentMethods: new Map([['m1', 'UPI']]),
};

let nextId = 1;
const entry = (createdAt: string, patch: Partial<HistoryEntry>): HistoryEntry => ({
  id: nextId++,
  createdAt,
  actorId: ME,
  actorName: 'Me',
  entityType: 'expenses',
  action: 'update',
  oldData: null,
  newData: null,
  ...patch,
});

describe('buildHistory', () => {
  it('groups one transaction into one event, newest first', () => {
    const events = buildHistory(
      [
        entry(T1, {
          action: 'insert',
          newData: { amount_minor: 90000, paid_by_participant_id: 'pa', split_method: 'equal' },
        }),
        entry(T1, {
          entityType: 'expense_splits',
          action: 'insert',
          newData: { participant_id: 'pb', position: 1, share_minor: 45000 },
        }),
        entry(T1, {
          entityType: 'expense_splits',
          action: 'insert',
          newData: { participant_id: 'pa', position: 0, share_minor: 45000 },
        }),
        entry(T2, {
          oldData: {
            title: 'Dinner',
            category_id: 'c1',
            payment_method_id: null,
            notes: null,
            updated_by: 'x',
          },
          newData: {
            title: 'Lunch',
            category_id: 'c2',
            payment_method_id: 'm1',
            notes: 'hi',
            updated_by: ME,
          },
        }),
        entry(T2, { entityType: 'expense_splits', action: 'delete', oldData: { participant_id: 'pb' } }),
        entry(T2, {
          entityType: 'expense_splits',
          action: 'insert',
          newData: { participant_id: 'pa', position: 0, share_minor: 90000, input_percent_bp: 10000 },
        }),
        entry(T3, { action: 'soft_delete', oldData: { deleted_at: null }, newData: { deleted_at: T3 } }),
      ],
      lookups,
    );

    expect(events.map((e) => e.summary)).toEqual([
      'deleted the expense',
      'updated the expense',
      'added the expense',
    ]);
    expect(events[2]?.details).toEqual([
      '₹900.00 paid by Asha, split equally',
      '  Asha: ₹450.00',
      '  Bala: ₹450.00',
    ]);
    expect(events[1]?.details).toEqual([
      'Title: “Dinner” → “Lunch”',
      'Category: Food → Travel',
      'Payment method: none → UPI',
      'Notes added',
      'Split changed to:',
      '  Asha: ₹900.00 (100%)',
    ]);
  });

  it('skips updates that only touched bookkeeping columns', () => {
    const events = buildHistory(
      [entry(T1, { oldData: { updated_by: 'x' }, newData: { updated_by: ME } })],
      lookups,
    );
    expect(events).toEqual([]);
  });
});
