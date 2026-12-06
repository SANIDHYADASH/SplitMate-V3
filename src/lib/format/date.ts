import { format, formatDistanceToNowStrict } from 'date-fns';
import { TZDate } from '@date-fns/tz';

/** "3 days ago" / "in 5 days" – relative to now. */
export function relativeTime(iso: string): string {
  return formatDistanceToNowStrict(new Date(iso), { addSuffix: true });
}

/** Profile date formats (DB check constraint) – date-fns patterns. */
export type DateFormat = 'dd/MM/yyyy' | 'MM/dd/yyyy' | 'yyyy-MM-dd' | 'dd MMM yyyy';
export const DEFAULT_DATE_FORMAT: DateFormat = 'dd MMM yyyy';
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

/** Calendar date ("2026-12-06", no time zone) in the user's format. */
export function formatDay(isoDate: string, pattern: string = DEFAULT_DATE_FORMAT): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return format(new Date(y, m - 1, d), pattern);
}

/** Timestamp shown in the user's time zone: "06 Dec 2026, 14:05". */
export function formatDateTime(
  iso: string,
  pattern: string = DEFAULT_DATE_FORMAT,
  timeZone = DEFAULT_TIME_ZONE,
): string {
  return format(new TZDate(iso, timeZone), `${pattern}, HH:mm`);
}

/** Today's calendar date in a time zone, as yyyy-MM-dd. */
export function todayIn(timeZone = DEFAULT_TIME_ZONE): string {
  return format(TZDate.tz(timeZone), 'yyyy-MM-dd');
}
