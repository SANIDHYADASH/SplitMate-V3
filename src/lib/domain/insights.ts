/**
 * Pure spending aggregations used by the dashboard and workspace overview.
 * All amounts are integer minor units; totals are guarded against leaving the safe-integer range.
 */
import {
  addDays,
  bucketStart,
  bucketStarts,
  daysBetween,
  type Bucket,
  type DateRange,
} from '@/lib/reports/filters';

export type SpendingRow = {
  workspaceId: string;
  amountMinor: number;
  /** Calendar date, yyyy-MM-dd. */
  expenseDate: string;
  categoryId: string;
  paidByParticipantId: string;
  /** The current user's share, or null when they are not part of the split. */
  myShareMinor: number | null;
};

export type MonthTotal = { key: string; totalMinor: number; count: number };
export type CategoryTotal = { categoryId: string; totalMinor: number; count: number };

export type SpendingSummary = {
  /** Oldest → newest, always `months` entries (empty months are zero). */
  months: MonthTotal[];
  current: { totalMinor: number; count: number; myShareMinor: number; paidByMeMinor: number };
  previousTotalMinor: number;
  /** Current month, largest first. */
  byCategory: CategoryTotal[];
};

function add(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new RangeError('Amount total is out of range');
  return sum;
}

/** The last `count` calendar months ending with the month of `today` (yyyy-MM-dd), as yyyy-MM keys. */
export function lastMonths(today: string, count: number): string[] {
  const [y, m] = today.split('-').map(Number);
  if (!y || !m || count < 1) return [];
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const index = y * 12 + (m - 1) - i;
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    keys.push(`${year}-${String(month).padStart(2, '0')}`);
  }
  return keys;
}

/** First day (yyyy-MM-dd) of the window returned by `lastMonths`. */
export function windowStart(today: string, count: number): string {
  const first = lastMonths(today, count)[0];
  return first ? `${first}-01` : today;
}

export function summariseSpending(
  rows: readonly SpendingRow[],
  options: { today: string; months: number; myParticipantIds: ReadonlySet<string> },
): SpendingSummary {
  const keys = lastMonths(options.today, options.months);
  const currentKey = keys[keys.length - 1];
  const previousKey = keys[keys.length - 2];
  const months = new Map<string, MonthTotal>(keys.map((key) => [key, { key, totalMinor: 0, count: 0 }]));
  const categories = new Map<string, CategoryTotal>();
  const current = { totalMinor: 0, count: 0, myShareMinor: 0, paidByMeMinor: 0 };

  for (const row of rows) {
    const key = row.expenseDate.slice(0, 7);
    const month = months.get(key);
    if (!month) continue;
    month.totalMinor = add(month.totalMinor, row.amountMinor);
    month.count += 1;
    if (key !== currentKey) continue;

    current.totalMinor = add(current.totalMinor, row.amountMinor);
    current.count += 1;
    if (row.myShareMinor !== null) current.myShareMinor = add(current.myShareMinor, row.myShareMinor);
    if (options.myParticipantIds.has(row.paidByParticipantId)) {
      current.paidByMeMinor = add(current.paidByMeMinor, row.amountMinor);
    }
    const category = categories.get(row.categoryId) ?? {
      categoryId: row.categoryId,
      totalMinor: 0,
      count: 0,
    };
    category.totalMinor = add(category.totalMinor, row.amountMinor);
    category.count += 1;
    categories.set(row.categoryId, category);
  }

  return {
    months: [...months.values()],
    current,
    previousTotalMinor: previousKey ? (months.get(previousKey)?.totalMinor ?? 0) : 0,
    byCategory: [...categories.values()].sort(
      (a, b) => b.totalMinor - a.totalMinor || a.categoryId.localeCompare(b.categoryId),
    ),
  };
}

export type RangeSummary = {
  current: { totalMinor: number; count: number; myShareMinor: number; paidByMeMinor: number };
  /** Total of the equally long period right before the range. */
  previousTotalMinor: number;
  /** One entry per bucket start overlapping the range (empty buckets are zero). */
  buckets: MonthTotal[];
};

/** The equally long period immediately before `range`. */
export function previousPeriod(range: DateRange): DateRange {
  const days = daysBetween(range.from, range.to);
  return { from: addDays(range.from, -days), to: addDays(range.from, -1) };
}

/** Spending in a date range, bucketed for charts, plus the previous period's total for comparison. */
export function summariseRange(
  rows: readonly SpendingRow[],
  options: { range: DateRange; bucket: Bucket; myParticipantIds: ReadonlySet<string> },
): RangeSummary {
  const { range, bucket } = options;
  const previous = previousPeriod(range);
  const buckets = new Map<string, MonthTotal>(
    bucketStarts(range, bucket).map((key) => [key, { key, totalMinor: 0, count: 0 }]),
  );
  const current = { totalMinor: 0, count: 0, myShareMinor: 0, paidByMeMinor: 0 };
  let previousTotalMinor = 0;

  for (const row of rows) {
    if (row.expenseDate >= previous.from && row.expenseDate <= previous.to) {
      previousTotalMinor = add(previousTotalMinor, row.amountMinor);
      continue;
    }
    if (row.expenseDate < range.from || row.expenseDate > range.to) continue;
    current.totalMinor = add(current.totalMinor, row.amountMinor);
    current.count += 1;
    if (row.myShareMinor !== null) current.myShareMinor = add(current.myShareMinor, row.myShareMinor);
    if (options.myParticipantIds.has(row.paidByParticipantId)) {
      current.paidByMeMinor = add(current.paidByMeMinor, row.amountMinor);
    }
    const b = buckets.get(bucketStart(row.expenseDate, bucket));
    if (b) {
      b.totalMinor = add(b.totalMinor, row.amountMinor);
      b.count += 1;
    }
  }
  return { current, previousTotalMinor, buckets: [...buckets.values()] };
}

/**
 * Whole-number percentage change from `previous` to `current` (integer maths, rounded half away from
 * zero). Null when there is no baseline to compare against.
 */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  const diff = BigInt(current - previous) * 200n;
  const base = BigInt(previous);
  const doubled = diff / base;
  // doubled = 2 × change%; round half away from zero.
  const rounded = doubled >= 0n ? (doubled + 1n) / 2n : (doubled - 1n) / 2n;
  return Number(rounded);
}

/** Share of `part` in `whole` as an integer percentage 0–100 (floor), for bar widths and labels. */
export function shareOf(part: number, whole: number): number {
  if (whole <= 0 || part <= 0) return 0;
  return Math.min(100, Number((BigInt(part) * 100n) / BigInt(whole)));
}

export type MeterStatus = 'ok' | 'warning' | 'over' | 'complete';

/**
 * Threshold status for "used vs limit" figures (budgets, allocations):
 * over the limit → over, exactly the limit → complete, at/above `warnAt`% → warning.
 */
export function meterStatus(value: number, max: number, warnAt = 80): MeterStatus {
  if (max > 0 && value > max) return 'over';
  if (max > 0 && value === max) return 'complete';
  return shareOf(value, max) >= warnAt ? 'warning' : 'ok';
}
