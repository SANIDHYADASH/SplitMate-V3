'use server';

import { fail, ok, type ActionResult } from '@/lib/action-result';
import { requireUserId } from '@/lib/auth/session';
import { formatMoney } from '@/lib/domain/money';
import { formatDay } from '@/lib/format/date';
import {
  normalizeSearchQuery,
  SEARCH_KINDS,
  SEARCH_MIN_LENGTH,
  searchResultHref,
  type SearchKind,
  type SearchResult,
  type SearchRow,
} from '@/lib/search';
import { createClient } from '@/lib/supabase/server';
import { dbFailure } from '@/server/db-error';
import { getMyPreferences } from '@/server/queries/expenses';
import { listCurrencies } from '@/server/queries/workspaces';

/** Everything the signed-in user can see that matches `query` (RLS-equivalent filtering in `search_all`). */
export async function searchAction(query: unknown): Promise<ActionResult<SearchResult[]>> {
  if (typeof query !== 'string') return fail('Enter something to search for.');
  const q = normalizeSearchQuery(query);
  if (q.length < SEARCH_MIN_LENGTH) return ok([]);
  await requireUserId();

  const supabase = await createClient();
  const [{ data, error }, currencies, prefs] = await Promise.all([
    supabase.rpc('search_all', { p_query: q, p_limit: 6 }),
    listCurrencies(),
    getMyPreferences(),
  ]);
  if (error) return dbFailure(error, 'search');

  const locales = new Map(currencies.map((c) => [c.code, c.locale]));
  const results: SearchResult[] = [];
  for (const row of (data ?? []) as SearchRow[]) {
    const href = searchResultHref(row);
    if (!href || !(SEARCH_KINDS as readonly string[]).includes(row.kind)) continue;
    const locale = row.currency ? locales.get(row.currency) : undefined;
    results.push({
      kind: row.kind as SearchKind,
      id: row.id,
      href,
      title: row.title ?? 'Untitled',
      subtitle: row.subtitle || null,
      workspaceName: row.kind === 'workspace' ? null : row.workspace_name,
      amount:
        row.amount_minor !== null && row.currency && locale
          ? formatMoney(row.amount_minor, { code: row.currency, locale })
          : null,
      date: row.occurred_on ? formatDay(row.occurred_on, prefs.dateFormat) : null,
    });
  }
  return ok(results);
}
