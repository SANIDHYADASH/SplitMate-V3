/**
 * Report types, date ranges, grouping and URL filter parsing (pure; shared by pages, the export route and
 * tests). Mirrors the limits enforced by `private.check_report_range` and `report_data` in migration 0013.
 */
import { formatDay } from '@/lib/format/date';
import { isValidIsoDate } from '@/lib/validation/expenses';
import { uuidSchema } from '@/lib/validation/workspaces';

export const REPORT_TYPES = [
  'overview',
  'categories',
  'people',
  'trend',
  'workspaces',
  'payment-methods',
  'balances',
  'settlements',
  'budgets',
  'transactions',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export type ReportScopeKind = 'workspace' | 'all';

type FilterKey = 'range' | 'category' | 'person' | 'method';

export type ReportMeta = {
  title: string;
  description: string;
  scopes: readonly ReportScopeKind[];
  filters: readonly FilterKey[];
};

export const REPORT_META: Record<ReportType, ReportMeta> = {
  overview: {
    title: 'Overview',
    description: 'Totals, trend and top categories at a glance.',
    scopes: ['workspace', 'all'],
    filters: ['range', 'category', 'person', 'method'],
  },
  categories: {
    title: 'Categories',
    description: 'Where the money goes, category by category.',
    scopes: ['workspace', 'all'],
    filters: ['range', 'person', 'method'],
  },
  people: {
    title: 'People',
    description: 'What each person paid and what their share was.',
    scopes: ['workspace', 'all'],
    filters: ['range', 'category', 'method'],
  },
  trend: {
    title: 'Spending trend',
    description: 'Spending per day, week or month.',
    scopes: ['workspace', 'all'],
    filters: ['range', 'category', 'person', 'method'],
  },
  workspaces: {
    title: 'Workspaces',
    description: 'Spending compared across your workspaces.',
    scopes: ['all'],
    filters: ['range', 'method'],
  },
  'payment-methods': {
    title: 'Payment methods',
    description: 'How expenses were paid.',
    scopes: ['workspace', 'all'],
    filters: ['range', 'category', 'person'],
  },
  balances: {
    title: 'Balances',
    description: 'Who owes whom right now, after settlements.',
    scopes: ['workspace', 'all'],
    filters: [],
  },
  settlements: {
    title: 'Settlements',
    description: 'Payments recorded between people.',
    scopes: ['workspace', 'all'],
    filters: ['range', 'person', 'method'],
  },
  budgets: {
    title: 'Budgets',
    description: 'Current budget periods: limit, spent and remaining.',
    scopes: ['workspace', 'all'],
    filters: [],
  },
  transactions: {
    title: 'Transactions',
    description: 'Every expense in the period, line by line.',
    scopes: ['workspace', 'all'],
    filters: ['range', 'category', 'person', 'method'],
  },
};

export function reportTypesFor(scope: ReportScopeKind): ReportType[] {
  return REPORT_TYPES.filter((t) => REPORT_META[t].scopes.includes(scope));
}

export function isReportType(value: string): value is ReportType {
  return (REPORT_TYPES as readonly string[]).includes(value);
}

/** Category and person ids belong to one workspace, so those filters only exist in workspace reports. */
export function supportsFilter(type: ReportType, scope: ReportScopeKind, filter: FilterKey): boolean {
  if (scope === 'all' && (filter === 'category' || filter === 'person')) return false;
  return REPORT_META[type].filters.includes(filter);
}

// ───────────────────────── dates ─────────────────────────

const DAY_MS = 86_400_000;
export const MAX_RANGE_DAYS = 3660;
export const MAX_BUCKETS = 400;

function toUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return toIso(new Date(toUtc(iso).getTime() + days * DAY_MS));
}

/** First day of the month `offset` months from the month of `iso`. */
export function monthStart(iso: string, offset = 0): string {
  const d = toUtc(iso);
  return toIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)));
}

/** Monday of the ISO week containing `iso`. */
export function weekStart(iso: string): string {
  return addDays(iso, -((toUtc(iso).getUTCDay() + 6) % 7));
}

/** Inclusive number of days from `from` to `to`. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / DAY_MS) + 1;
}

export const RANGE_PRESETS = [
  'this-month',
  'last-month',
  'last-30-days',
  'last-3-months',
  'this-year',
  'last-12-months',
  'custom',
] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export const RANGE_LABELS: Record<RangePreset, string> = {
  'this-month': 'This month',
  'last-month': 'Last month',
  'last-30-days': 'Last 30 days',
  'last-3-months': 'Last 3 months',
  'this-year': 'This year',
  'last-12-months': 'Last 12 months',
  custom: 'Custom dates',
};

export type DateRange = { from: string; to: string };

/** Calendar range of a preset relative to `today` (the user's local date). */
export function presetRange(preset: Exclude<RangePreset, 'custom'>, today: string): DateRange {
  switch (preset) {
    case 'this-month':
      return { from: monthStart(today), to: today };
    case 'last-month':
      return { from: monthStart(today, -1), to: addDays(monthStart(today), -1) };
    case 'last-30-days':
      return { from: addDays(today, -29), to: today };
    case 'last-3-months':
      return { from: monthStart(today, -2), to: today };
    case 'this-year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'last-12-months':
      return { from: monthStart(today, -11), to: today };
  }
}

/** Same rules as `private.check_report_range`. */
export function isValidRange(from: string, to: string): boolean {
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) return false;
  if (from > to || from < '2000-01-01' || to > '2100-12-31') return false;
  return daysBetween(from, to) <= MAX_RANGE_DAYS;
}

// ───────────────────────── grouping ─────────────────────────

export const BUCKETS = ['day', 'week', 'month'] as const;
export type Bucket = (typeof BUCKETS)[number];
export const BUCKET_LABELS: Record<Bucket, string> = { day: 'Day', week: 'Week', month: 'Month' };

/** Number of buckets `report_data` returns for a range (weeks start on Monday). */
export function bucketCount(range: DateRange, bucket: Bucket): number {
  if (bucket === 'day') return daysBetween(range.from, range.to);
  if (bucket === 'week') return (daysBetween(weekStart(range.from), weekStart(range.to)) - 1) / 7 + 1;
  const [fy, fm] = range.from.split('-').map(Number);
  const [ty, tm] = range.to.split('-').map(Number);
  return (ty! - fy!) * 12 + (tm! - fm!) + 1;
}

/** Days for ranges up to a month, weeks up to ~6 months, months beyond. */
export function autoBucket(range: DateRange): Bucket {
  const days = daysBetween(range.from, range.to);
  if (days <= 31) return 'day';
  if (days <= 183) return 'week';
  return 'month';
}

/** Start of the bucket containing `iso` (weeks start on Monday, as in `report_data`). */
export function bucketStart(iso: string, bucket: Bucket): string {
  if (bucket === 'day') return iso;
  return bucket === 'week' ? weekStart(iso) : monthStart(iso);
}

/** Every bucket start overlapping the range, oldest first (the same gap-filled series `report_data` returns). */
export function bucketStarts(range: DateRange, bucket: Bucket): string[] {
  const starts: string[] = [];
  for (let s = bucketStart(range.from, bucket); s <= range.to;) {
    starts.push(s);
    s = bucket === 'day' ? addDays(s, 1) : bucket === 'week' ? addDays(s, 7) : monthStart(s, 1);
  }
  return starts;
}

/** Short axis label for a bucket start. */
export function bucketLabel(start: string, bucket: Bucket): string {
  if (bucket === 'month') return formatDay(start, 'MMM yy');
  return formatDay(start, 'd MMM');
}

/** Table label for a bucket start. */
export function bucketTitle(start: string, bucket: Bucket, dateFormat: string): string {
  if (bucket === 'month') return formatDay(start, 'MMMM yyyy');
  if (bucket === 'week') return `Week of ${formatDay(start, dateFormat)}`;
  return formatDay(start, dateFormat);
}

// ───────────────────────── URL filters ─────────────────────────

export type ReportFilters = {
  type: ReportType;
  range: RangePreset;
  from: string;
  to: string;
  /** What the user asked for ("auto" picks by range length). */
  group: Bucket | 'auto';
  /** Grouping actually used (never more than MAX_BUCKETS buckets). */
  bucket: Bucket;
  category: string | null;
  person: string | null;
  method: string | null;
  /** Cross-workspace reports only: workspaces in this currency are included. */
  currency: string | null;
  /** Workspace reports: the workspace reported on. */
  workspace: string | null;
  page: number;
};

type Params = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value) ?? '';
const uuidOrNull = (value: string) => (uuidSchema.safeParse(value).success ? value : null);

/**
 * Reads report filters from URL search params. Malformed values fall back to defaults instead of erroring
 * (the URL is user-editable), and filters that do not apply to the report type / scope are dropped.
 */
export function parseReportFilters(
  params: Params,
  opts: { today: string; scope: ReportScopeKind; defaultType?: ReportType },
): ReportFilters {
  const available = reportTypesFor(opts.scope);
  const rawType = first(params.type);
  const type = (available as string[]).includes(rawType)
    ? (rawType as ReportType)
    : (opts.defaultType ?? 'overview');

  const rawRange = first(params.range);
  let range: RangePreset = (RANGE_PRESETS as readonly string[]).includes(rawRange)
    ? (rawRange as RangePreset)
    : 'this-month';
  let dates: DateRange;
  if (range === 'custom') {
    const from = first(params.from);
    const to = first(params.to);
    if (isValidRange(from, to)) dates = { from, to };
    else {
      range = 'this-month';
      dates = presetRange(range, opts.today);
    }
  } else {
    dates = presetRange(range, opts.today);
  }

  const rawGroup = first(params.group);
  const group = (BUCKETS as readonly string[]).includes(rawGroup) ? (rawGroup as Bucket) : 'auto';
  const bucket = group !== 'auto' && bucketCount(dates, group) <= MAX_BUCKETS ? group : autoBucket(dates);

  const page = Number.parseInt(first(params.page), 10);
  const currency = first(params.currency).toUpperCase();
  const allows = (f: FilterKey) => supportsFilter(type, opts.scope, f);

  return {
    type,
    range,
    from: dates.from,
    to: dates.to,
    group,
    bucket,
    category: allows('category') ? uuidOrNull(first(params.category)) : null,
    person: allows('person') ? uuidOrNull(first(params.person)) : null,
    method: allows('method') ? uuidOrNull(first(params.method)) : null,
    currency: opts.scope === 'all' && /^[A-Z]{3}$/.test(currency) ? currency : null,
    workspace: opts.scope === 'workspace' ? uuidOrNull(first(params.workspace)) : null,
    page: Number.isSafeInteger(page) && page > 0 && page <= 10_000 ? page : 1,
  };
}

/** Inverse of parseReportFilters; defaults are left out to keep URLs short. Page is opt-in. */
export function reportFiltersToParams(
  filters: ReportFilters,
  opts: { page?: boolean; type?: boolean } = {},
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.workspace) params.set('workspace', filters.workspace);
  if (opts.type !== false) params.set('type', filters.type);
  if (filters.range !== 'this-month') params.set('range', filters.range);
  if (filters.range === 'custom') {
    params.set('from', filters.from);
    params.set('to', filters.to);
  }
  if (filters.group !== 'auto') params.set('group', filters.group);
  if (filters.category) params.set('category', filters.category);
  if (filters.person) params.set('person', filters.person);
  if (filters.method) params.set('method', filters.method);
  if (filters.currency) params.set('currency', filters.currency);
  if (opts.page && filters.page > 1) params.set('page', String(filters.page));
  return params;
}

/** "1 Jan 2026 – 31 Mar 2026" (or a single day). */
export function formatRange(range: DateRange, dateFormat: string): string {
  const from = formatDay(range.from, dateFormat);
  return range.from === range.to ? from : `${from} – ${formatDay(range.to, dateFormat)}`;
}
