import 'server-only';
import { fail, type ActionResult } from '@/lib/action-result';

export const GENERIC_ERROR = 'Something went wrong. Please try again.';

type DbError = { code?: string; message: string; details?: string | null; hint?: string | null };

/**
 * Translates a PostgREST error into a user-safe message.
 * P0001 (raise exception) and 42501 (insufficient privilege) carry messages written for users by our RPCs;
 * anything else is logged server-side and replaced by a generic message.
 */
export function dbErrorMessage(
  error: DbError,
  context: string,
  overrides: Record<string, string> = {},
): string {
  const code = error.code ?? '';
  if (overrides[code]) return overrides[code];
  if (code === 'P0001') return error.message;
  if (code === '42501') {
    return error.message.startsWith('permission denied') || error.message.includes('row-level security')
      ? 'You do not have permission to do this.'
      : error.message;
  }
  if (code === '23505') return 'That already exists.';
  console.error(`[db] ${context} failed`, {
    code,
    message: error.message,
    details: error.details,
    hint: error.hint,
  });
  return GENERIC_ERROR;
}

export function dbFailure(
  error: DbError,
  context: string,
  overrides?: Record<string, string>,
): ActionResult<never> {
  return fail(dbErrorMessage(error, context, overrides));
}
