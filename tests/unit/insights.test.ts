import { describe, expect, it } from 'vitest';
import {
  lastMonths,
  meterStatus,
  percentChange,
  previousPeriod,
  shareOf,
  summariseRange,
  summariseSpending,
  windowStart,
  type SpendingRow,
} from '@/lib/domain/insights';
import { formatMoneyCompact } from '@/lib/domain/money';

describe('lastMonths / windowStart', () => {
  it('lists months oldest to newest, ending with the current month', () => {
    expect(lastMonths('2026-12-06', 3)).toEqual(['2026-10', '2026-11', '2026-12']);
  });

  it('wraps across a year boundary', () => {
    expect(lastMonths('2027-02-28', 4)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(windowStart('2027-02-28', 4)).toBe('2026-11-01');
  });

  it('handles bad input without throwing', () => {
    expect(lastMonths('nonsense', 3)).toEqual([]);
    expect(lastMonths('2026-12-06', 0)).toEqual([]);
    expect(windowStart('2026-12-06', 0)).toBe('2026-12-06');
  });
});

const row = (over: Partial<SpendingRow>): SpendingRow => ({
  workspaceId: 'w1',
  amountMinor: 1000,
  expenseDate: '2026-12-01',
  categoryId: 'food',
  paidByParticipantId: 'me',
  myShareMinor: null,
  ...over,
});

describe('summariseRange', () => {
  const range = { from: '2026-12-01', to: '2026-12-15' };
  const mine = new Set(['me']);

  it('compares with the equally long previous period', () => {
    expect(previousPeriod(range)).toEqual({ from: '2026-11-16', to: '2026-11-30' });
    expect(previousPeriod({ from: '2026-03-01', to: '2026-03-01' })).toEqual({
      from: '2026-02-28',
      to: '2026-02-28',
    });
  });

  it('totals the range, buckets by week and ignores rows outside both periods', () => {
    const s = summariseRange(
      [
        row({ expenseDate: '2026-12-01', amountMinor: 500, myShareMinor: 250 }),
        row({ expenseDate: '2026-12-08', amountMinor: 700, paidByParticipantId: 'other' }),
        row({ expenseDate: '2026-12-15', amountMinor: 300, myShareMinor: 100 }),
        row({ expenseDate: '2026-11-20', amountMinor: 900 }),
        row({ expenseDate: '2026-11-10', amountMinor: 50_000 }),
        row({ expenseDate: '2026-12-16', amountMinor: 50_000 }),
      ],
      { range, bucket: 'week', myParticipantIds: mine },
    );
    expect(s.current).toEqual({ totalMinor: 1500, count: 3, myShareMinor: 350, paidByMeMinor: 800 });
    expect(s.previousTotalMinor).toBe(900);
    // Weeks start on Monday: 30 Nov, 7 Dec, 14 Dec.
    expect(s.buckets).toEqual([
      { key: '2026-11-30', totalMinor: 500, count: 1 },
      { key: '2026-12-07', totalMinor: 700, count: 1 },
      { key: '2026-12-14', totalMinor: 300, count: 1 },
    ]);
  });

  it('gap-fills monthly buckets', () => {
    const s = summariseRange([row({ expenseDate: '2026-12-03' })], {
      range: { from: '2026-10-01', to: '2026-12-15' },
      bucket: 'month',
      myParticipantIds: mine,
    });
    expect(s.buckets.map((b) => [b.key, b.totalMinor])).toEqual([
      ['2026-10-01', 0],
      ['2026-11-01', 0],
      ['2026-12-01', 1000],
    ]);
  });
});

describe('summariseSpending', () => {
  const options = { today: '2026-12-15', months: 3, myParticipantIds: new Set(['me']) };

  it('buckets by month and fills empty months with zero', () => {
    const s = summariseSpending(
      [
        row({ expenseDate: '2026-10-31', amountMinor: 500 }),
        row({ expenseDate: '2026-12-01', amountMinor: 1200 }),
        row({ expenseDate: '2026-12-15', amountMinor: 300 }),
      ],
      options,
    );
    expect(s.months).toEqual([
      { key: '2026-10', totalMinor: 500, count: 1 },
      { key: '2026-11', totalMinor: 0, count: 0 },
      { key: '2026-12', totalMinor: 1500, count: 2 },
    ]);
    expect(s.previousTotalMinor).toBe(0);
  });

  it('totals the current month, my share and what I paid', () => {
    const s = summariseSpending(
      [
        row({ amountMinor: 1000, myShareMinor: 250, paidByParticipantId: 'me' }),
        row({ amountMinor: 600, myShareMinor: 200, paidByParticipantId: 'friend' }),
        row({ amountMinor: 400, myShareMinor: null, paidByParticipantId: 'friend' }),
        row({ expenseDate: '2026-11-30', amountMinor: 999, myShareMinor: 999 }),
      ],
      options,
    );
    expect(s.current).toEqual({ totalMinor: 2000, count: 3, myShareMinor: 450, paidByMeMinor: 1000 });
    expect(s.previousTotalMinor).toBe(999);
  });

  it('ranks current-month categories largest first, ties by id', () => {
    const s = summariseSpending(
      [
        row({ categoryId: 'travel', amountMinor: 300 }),
        row({ categoryId: 'food', amountMinor: 500 }),
        row({ categoryId: 'bills', amountMinor: 300 }),
        row({ categoryId: 'food', amountMinor: 100 }),
        row({ categoryId: 'old', amountMinor: 9999, expenseDate: '2026-11-02' }),
      ],
      options,
    );
    expect(s.byCategory).toEqual([
      { categoryId: 'food', totalMinor: 600, count: 2 },
      { categoryId: 'bills', totalMinor: 300, count: 1 },
      { categoryId: 'travel', totalMinor: 300, count: 1 },
    ]);
  });

  it('ignores rows outside the window', () => {
    const s = summariseSpending(
      [row({ expenseDate: '2026-09-30' }), row({ expenseDate: '2027-01-01' })],
      options,
    );
    expect(s.months.every((m) => m.count === 0)).toBe(true);
    expect(s.current.count).toBe(0);
  });

  it('refuses totals beyond the safe-integer range', () => {
    const big = Number.MAX_SAFE_INTEGER - 10;
    expect(() => summariseSpending([row({ amountMinor: big }), row({ amountMinor: 100 })], options)).toThrow(
      RangeError,
    );
  });
});

describe('percentChange', () => {
  it('rounds half away from zero with integer maths', () => {
    expect(percentChange(1015, 1000)).toBe(2); // +1.5%
    expect(percentChange(1014, 1000)).toBe(1); // +1.4%
    expect(percentChange(985, 1000)).toBe(-2); // −1.5%
    expect(percentChange(986, 1000)).toBe(-1); // −1.4%
    expect(percentChange(2000, 1000)).toBe(100);
    expect(percentChange(0, 1000)).toBe(-100);
    expect(percentChange(1000, 1000)).toBe(0);
  });

  it('returns null without a positive baseline', () => {
    expect(percentChange(500, 0)).toBeNull();
    expect(percentChange(500, -1)).toBeNull();
  });

  it('stays exact for large amounts', () => {
    expect(percentChange(900_000_000_001, 600_000_000_000)).toBe(50);
  });
});

describe('shareOf', () => {
  it('floors to a whole percentage and clamps to 0–100', () => {
    expect(shareOf(1, 3)).toBe(33);
    expect(shareOf(2, 3)).toBe(66);
    expect(shareOf(5, 5)).toBe(100);
    expect(shareOf(7, 5)).toBe(100);
    expect(shareOf(0, 5)).toBe(0);
    expect(shareOf(5, 0)).toBe(0);
    expect(shareOf(-5, 10)).toBe(0);
  });
});

describe('meterStatus', () => {
  it('classifies usage against a limit', () => {
    expect(meterStatus(10, 100)).toBe('ok');
    expect(meterStatus(80, 100)).toBe('warning');
    expect(meterStatus(79, 100, 80)).toBe('ok');
    expect(meterStatus(100, 100)).toBe('complete');
    expect(meterStatus(101, 100)).toBe('over');
    expect(meterStatus(99, 100, 101)).toBe('ok');
    expect(meterStatus(0, 0)).toBe('ok');
  });
});

describe('formatMoneyCompact', () => {
  it('abbreviates large amounts and keeps the currency', () => {
    const inr = { code: 'INR', locale: 'en-IN' };
    const usd = { code: 'USD', locale: 'en-US' };
    expect(formatMoneyCompact(0, usd)).toBe('$0');
    expect(formatMoneyCompact(1_250_000, usd)).toBe('$12.5K');
    expect(formatMoneyCompact(150_000_000, usd)).toBe('$1.5M');
    expect(formatMoneyCompact(10_000_000, inr)).toContain('₹');
  });
});
