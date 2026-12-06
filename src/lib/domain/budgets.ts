/**
 * Budget periods, progress and alert levels (ARCHITECTURE §6). Mirrors `private.budget_window` and the alert
 * evaluation in migration 0012; DB tests assert parity. Dates are ISO `yyyy-MM-dd` strings; money is integer
 * minor units.
 */

export type BudgetPeriod = 'weekly' | 'monthly' | 'yearly' | 'custom';

export type BudgetSchedule = {
  period: BudgetPeriod;
  isRecurring: boolean;
  startDate: string;
  endDate: string | null;
};

export type BudgetWindow = { start: string; end: string };

export const DEFAULT_ALERT_THRESHOLDS = [50, 75, 90, 100] as const;
/** Alert level recorded when spending goes over the budget. */
export const EXCEEDED_LEVEL = 101;

export const PERIOD_LABELS: Record<BudgetPeriod, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
  custom: 'Custom dates',
};

const DAY_MS = 86_400_000;

function toUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  return toIso(new Date(toUtc(iso).getTime() + days * DAY_MS));
}

/** Adds months like PostgreSQL: the day clamps to the end of a shorter month (31 Jan + 1 month = 28 Feb). */
function addMonths(iso: string, months: number): string {
  const date = toUtc(iso);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return toIso(target);
}

function addPeriod(iso: string, period: Exclude<BudgetPeriod, 'custom'>, count = 1): string {
  if (period === 'weekly') return addDays(iso, 7 * count);
  return addMonths(iso, period === 'monthly' ? count : 12 * count);
}

/** Start of the calendar week (Monday), month or year containing `iso`. */
function periodStart(iso: string, period: Exclude<BudgetPeriod, 'custom'>): string {
  const date = toUtc(iso);
  if (period === 'weekly') return addDays(iso, -((date.getUTCDay() + 6) % 7));
  if (period === 'monthly') return `${iso.slice(0, 7)}-01`;
  return `${iso.slice(0, 4)}-01-01`;
}

/**
 * The budget window that applies on `asOf`.
 * - custom: start..end
 * - non-recurring: one period from the start date
 * - recurring: the calendar week (Monday start) / month / year containing `asOf`, never before the start date
 *   (before the start date, the first window is returned).
 */
export function budgetWindow(schedule: BudgetSchedule, asOf: string): BudgetWindow {
  const { period, isRecurring, startDate, endDate } = schedule;
  if (period === 'custom') return { start: startDate, end: endDate ?? startDate };
  if (!isRecurring) return { start: startDate, end: addDays(addPeriod(startDate, period), -1) };
  const anchor = asOf > startDate ? asOf : startDate;
  const calendarStart = periodStart(anchor, period);
  return {
    start: calendarStart > startDate ? calendarStart : startDate,
    end: addDays(addPeriod(calendarStart, period), -1),
  };
}

/** Windows newest first, up to `count`, ending with the one containing `asOf` (mirrors `budget_history`). */
export function recentWindows(schedule: BudgetSchedule, asOf: string, count: number): BudgetWindow[] {
  const first = budgetWindow(schedule, asOf);
  if (schedule.period === 'custom' || !schedule.isRecurring) return [first];
  const result: BudgetWindow[] = [first];
  let cursor = first;
  while (result.length < count && cursor.start > schedule.startDate) {
    cursor = budgetWindow(schedule, addDays(cursor.start, -1));
    result.push(cursor);
  }
  return result;
}

/** Inclusive number of days in a window. */
export function windowDays(window: BudgetWindow): number {
  return Math.round((toUtc(window.end).getTime() - toUtc(window.start).getTime()) / DAY_MS) + 1;
}

export type BudgetStatus = 'on_track' | 'notice' | 'caution' | 'warning' | 'reached' | 'exceeded';

/** Status band: < 50 % on track · ≥ 50 · ≥ 75 · ≥ 90 · exactly 100 % reached · over 100 % exceeded. */
export function budgetStatus(spentMinor: number, amountMinor: number): BudgetStatus {
  const spent = BigInt(spentMinor) * 100n;
  const amount = BigInt(amountMinor);
  if (spentMinor > amountMinor) return 'exceeded';
  if (spentMinor === amountMinor) return 'reached';
  if (spent >= 90n * amount) return 'warning';
  if (spent >= 75n * amount) return 'caution';
  if (spent >= 50n * amount) return 'notice';
  return 'on_track';
}

export const STATUS_LABELS: Record<BudgetStatus, string> = {
  on_track: 'On track',
  notice: 'Half used',
  caution: 'Watch spending',
  warning: 'Almost used',
  reached: 'Fully used',
  exceeded: 'Over budget',
};

/** Whole percentage used (floor), uncapped so over-spending reads e.g. 120 %. */
export function percentUsed(spentMinor: number, amountMinor: number): number {
  if (amountMinor <= 0 || spentMinor <= 0) return 0;
  return Number((BigInt(spentMinor) * 100n) / BigInt(amountMinor));
}

/** Alert levels reached by `spent` (thresholds where spent ≥ t % of the amount, plus 101 when over). */
export function crossedLevels(spentMinor: number, amountMinor: number, thresholds: readonly number[]): number[] {
  const spent = BigInt(spentMinor) * 100n;
  const levels = [...new Set(thresholds)].filter((t) => spent >= BigInt(t) * BigInt(amountMinor)).sort((a, b) => a - b);
  if (spentMinor > amountMinor) levels.push(EXCEEDED_LEVEL);
  return levels;
}

export type BudgetPace = {
  /** Days elapsed in the window including `asOf` (0 before the window starts). */
  elapsedDays: number;
  totalDays: number;
  remainingDays: number;
  /** Spend expected by `asOf` if the budget were used evenly (floor). */
  expectedByNowMinor: number;
  /** Linear projection of spending at the end of the window (floor); null before any day has elapsed. */
  projectedMinor: number | null;
  /** What can still be spent per remaining day (floor, ≥ 0); null when the window has ended. */
  dailyAllowanceMinor: number | null;
};

/** Pace figures for the current window. Integer maths only. */
export function budgetPace(window: BudgetWindow, asOf: string, spentMinor: number, amountMinor: number): BudgetPace {
  const totalDays = windowDays(window);
  const elapsedDays =
    asOf < window.start ? 0 : asOf > window.end ? totalDays : windowDays({ start: window.start, end: asOf });
  const remainingDays = totalDays - elapsedDays;
  const expectedByNowMinor = Number((BigInt(amountMinor) * BigInt(elapsedDays)) / BigInt(totalDays));
  const projectedMinor =
    elapsedDays === 0 ? null : Number((BigInt(spentMinor) * BigInt(totalDays)) / BigInt(elapsedDays));
  // Today still counts as a spending day while the window is open.
  const spendingDays = asOf > window.end ? 0 : asOf < window.start ? totalDays : remainingDays + 1;
  const left = Math.max(0, amountMinor - spentMinor);
  const dailyAllowanceMinor = spendingDays === 0 ? null : Math.floor(left / spendingDays);
  return { elapsedDays, totalDays, remainingDays, expectedByNowMinor, projectedMinor, dailyAllowanceMinor };
}
