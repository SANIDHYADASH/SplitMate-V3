import { z } from 'zod';
import type { DateFormat } from '@/lib/format/date';

export const DATE_FORMATS: DateFormat[] = ['dd MMM yyyy', 'dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'];
export const THEMES = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof THEMES)[number];
/** The app only offers an explicit light/dark switch ('system' is the DB default for new profiles). */
export type ThemeChoice = Exclude<ThemePreference, 'system'>;

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'light' || value === 'dark';
}

/** IANA zone known to this runtime (the DB re-checks against pg_timezone_names). */
export function isValidTimeZone(value: string): boolean {
  if (!value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const profileSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter your name').max(100, 'Name must be at most 100 characters'),
  preferredCurrency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, 'Choose a currency'),
  timeZone: z.string().trim().refine(isValidTimeZone, 'Choose a valid time zone'),
  dateFormat: z.enum(DATE_FORMATS as [DateFormat, ...DateFormat[]], 'Choose a date format'),
});
export type ProfileInput = z.input<typeof profileSchema>;

export const AVATAR_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|png)$/;

/** `{userId}/{uuid}.webp|png` – the only shape the avatar action accepts. */
export function isAvatarPath(userId: string, path: string): boolean {
  const prefix = `${userId}/`;
  return path.startsWith(prefix) && AVATAR_FILE.test(path.slice(prefix.length));
}
