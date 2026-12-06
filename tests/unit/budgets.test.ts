import { describe, expect, it } from 'vitest';

import {
  budgetPace,
  budgetStatus,
  budgetWindow,
  crossedLevels,
  percentUsed,
  recentWindows,
  windowDays,
  type BudgetSchedule,
} from '@/lib/domain/budgets';

const monthly: BudgetSchedule = {
  period: 'monthly',
  isRecurring: true,
  startDate: '2026-01-01',
  endDate: null,
};

describe('budgetWindow', () => {
  it('uses calendar months for recurring monthly budgets', () => {
    expect(budgetWindow(monthly, '2026-03-15')).toEqual({ start: '2026-03-01', end: '2026-03-31' });
    expect(budgetWindow(monthly, '2028-02-29')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(budgetWindow(monthly, '2026-12-31')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });

  it('starts the first window on the start date and returns it before the budget starts', () => {
    const s: BudgetSchedule = { ...monthly, startDate: '2026-03-10' };
    expect(budgetWindow(s, '2026-03-20')).toEqual({ start: '2026-03-10', end: '2026-03-31' });
    expect(budgetWindow(s, '2026-01-05')).toEqual({ start: '2026-03-10', end: '2026-03-31' });
    expect(budgetWindow(s, '2026-04-02')).toEqual({ start: '2026-04-01', end: '2026-04-30' });
  });

  it('uses Monday-to-Sunday weeks', () => {
    const s: BudgetSchedule = { period: 'weekly', isRecurring: true, startDate: '2026-01-01', endDate: null };
    // 2026-12-06 is a Sunday; 2026-12-07 a Monday.
    expect(budgetWindow(s, '2026-12-06')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(budgetWindow(s, '2026-12-07')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    expect(budgetWindow(s, '2026-12-31')).toEqual({ start: '2026-12-28', end: '2027-01-03' });
  });

  it('uses calendar years', () => {
    const s: BudgetSchedule = { period: 'yearly', isRecurring: true, startDate: '2025-06-01', endDate: null };
    expect(budgetWindow(s, '2025-07-01')).toEqual({ start: '2025-06-01', end: '2025-12-31' });
    expect(budgetWindow(s, '2027-02-01')).toEqual({ start: '2027-01-01', end: '2027-12-31' });
  });

  it('covers one period from the start date when not recurring (PostgreSQL month clamping)', () => {
    const once = (period: 'weekly' | 'monthly' | 'yearly', startDate: string) =>
      budgetWindow({ period, isRecurring: false, startDate, endDate: null }, '2030-01-01');
    expect(once('monthly', '2026-01-31')).toEqual({ start: '2026-01-31', end: '2026-02-27' });
    expect(once('monthly', '2026-03-15')).toEqual({ start: '2026-03-15', end: '2026-04-14' });
    expect(once('weekly', '2026-12-03')).toEqual({ start: '2026-12-03', end: '2026-12-09' });
    expect(once('yearly', '2028-02-29')).toEqual({ start: '2028-02-29', end: '2029-02-27' });
  });

  it('uses the fixed range for custom budgets', () => {
    const s: BudgetSchedule = {
      period: 'custom',
      isRecurring: false,
      startDate: '2026-12-20',
      endDate: '2027-01-05',
    };
    expect(budgetWindow(s, '2026-01-01')).toEqual({ start: '2026-12-20', end: '2027-01-05' });
    expect(windowDays(budgetWindow(s, '2026-01-01'))).toBe(17);
  });
});

describe('recentWindows', () => {
  it('walks back period by period, stopping at the start date', () => {
    const s: BudgetSchedule = { ...monthly, startDate: '2026-09-15' };
    expect(recentWindows(s, '2026-12-05', 6)).toEqual([
      { start: '2026-12-01', end: '2026-12-31' },
      { start: '2026-11-01', end: '2026-11-30' },
      { start: '2026-10-01', end: '2026-10-31' },
      { start: '2026-09-15', end: '2026-09-30' },
    ]);
    expect(recentWindows(s, '2026-12-05', 2)).toHaveLength(2);
  });

  it('returns a single window for one-off budgets', () => {
    expect(
      recentWindows(
        { period: 'monthly', isRecurring: false, startDate: '2026-01-01', endDate: null },
        '2026-12-01',
        6,
      ),
    ).toEqual([{ start: '2026-01-01', end: '2026-01-31' }]);
  });
});

describe('budgetStatus / percentUsed / crossedLevels', () => {
  it('maps spending to status bands', () => {
    expect(budgetStatus(0, 10000)).toBe('on_track');
    expect(budgetStatus(4999, 10000)).toBe('on_track');
    expect(budgetStatus(5000, 10000)).toBe('notice');
    expect(budgetStatus(7500, 10000)).toBe('caution');
    expect(budgetStatus(9000, 10000)).toBe('warning');
    expect(budgetStatus(9999, 10000)).toBe('warning');
    expect(budgetStatus(10000, 10000)).toBe('reached');
    expect(budgetStatus(10001, 10000)).toBe('exceeded');
  });

  it('uses exact integer thresholds (no float rounding)', () => {
    // 1/3 of 3 minor units: 50 % of 3 = 1.5 → 1 unit is below, 2 units are above.
    expect(budgetStatus(1, 3)).toBe('on_track');
    expect(budgetStatus(2, 3)).toBe('notice');
    expect(percentUsed(2, 3)).toBe(66);
    expect(percentUsed(999_999_999_999, 1)).toBe(99_999_999_999_900);
    expect(percentUsed(12000, 10000)).toBe(120);
  });

  it('lists crossed alert levels, adding 101 when exceeded', () => {
    expect(crossedLevels(0, 10000, [50, 75, 90, 100])).toEqual([]);
    expect(crossedLevels(7600, 10000, [90, 50, 75, 100])).toEqual([50, 75]);
    expect(crossedLevels(10000, 10000, [50, 75, 90, 100])).toEqual([50, 75, 90, 100]);
    expect(crossedLevels(10001, 10000, [80])).toEqual([80, 101]);
  });
});

describe('budgetPace', () => {
  const window = { start: '2026-12-01', end: '2026-12-31' };

  it('projects spending linearly and computes a daily allowance', () => {
    const pace = budgetPace(window, '2026-12-10', 50000, 310000);
    expect(pace).toMatchObject({ elapsedDays: 10, totalDays: 31, remainingDays: 21 });
    expect(pace.expectedByNowMinor).toBe(100000);
    expect(pace.projectedMinor).toBe(155000);
    // 260000 left over 22 spending days (today included).
    expect(pace.dailyAllowanceMinor).toBe(11818);
  });

  it('handles windows that have not started or have ended', () => {
    expect(budgetPace(window, '2026-11-20', 0, 31000)).toMatchObject({
      elapsedDays: 0,
      projectedMinor: null,
      dailyAllowanceMinor: 1000,
      expectedByNowMinor: 0,
    });
    expect(budgetPace(window, '2027-01-02', 40000, 31000)).toMatchObject({
      elapsedDays: 31,
      remainingDays: 0,
      projectedMinor: 40000,
      dailyAllowanceMinor: null,
    });
  });

  it('never suggests a negative allowance when over budget', () => {
    expect(budgetPace(window, '2026-12-10', 400000, 310000).dailyAllowanceMinor).toBe(0);
  });
});
