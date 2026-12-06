import 'server-only';
import { revalidatePath } from 'next/cache';
import { uuidSchema } from '@/lib/validation/workspaces';

/** Every page renders per-request data, so mutations refresh the whole app tree (incl. switcher and badges). */
export function revalidateApp(): void {
  revalidatePath('/', 'layout');
}

/** Server actions are public endpoints: ids arriving from the client must be validated. */
export function parseIds<const K extends string>(ids: Record<K, unknown>): Record<K, string> | null {
  const out = {} as Record<K, string>;
  for (const [key, value] of Object.entries(ids) as Array<[K, unknown]>) {
    const parsed = uuidSchema.safeParse(value);
    if (!parsed.success) return null;
    out[key] = parsed.data;
  }
  return out;
}

export const INVALID_REQUEST = 'This request is invalid. Refresh the page and try again.';
