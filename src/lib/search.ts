export const SEARCH_KINDS = [
  'workspace',
  'expense',
  'settlement',
  'participant',
  'category',
  'budget',
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
  workspace: 'Workspaces',
  expense: 'Expenses',
  settlement: 'Settlements',
  participant: 'People',
  category: 'Categories',
  budget: 'Budgets',
};

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 100;

export type SearchRow = {
  kind: string;
  id: string;
  workspace_id: string | null;
  workspace_name: string | null;
  title: string | null;
  subtitle: string | null;
  amount_minor: number | null;
  currency: string | null;
  occurred_on: string | null;
};

export type SearchResult = {
  kind: SearchKind;
  id: string;
  href: string;
  title: string;
  subtitle: string | null;
  workspaceName: string | null;
  amount: string | null;
  date: string | null;
};

/** Where a result opens; null for an unknown kind. */
export function searchResultHref(row: Pick<SearchRow, 'kind' | 'id' | 'workspace_id'>): string | null {
  const ws = row.workspace_id ? `/w/${row.workspace_id}` : null;
  switch (row.kind) {
    case 'workspace':
      return `/w/${row.id}`;
    case 'expense':
      return ws && `${ws}/expenses/${row.id}`;
    case 'settlement':
      return ws && `${ws}/settlements`;
    case 'participant':
      return ws && `${ws}/expenses?person=${row.id}`;
    case 'category':
      return ws && `${ws}/expenses?category=${row.id}`;
    case 'budget':
      return ws ? `${ws}/budgets/${row.id}` : `/budgets/${row.id}`;
    default:
      return null;
  }
}

/** Collapses whitespace and trims to the length the database accepts. */
export function normalizeSearchQuery(query: string): string {
  return query.replace(/\s+/g, ' ').trim().slice(0, SEARCH_MAX_LENGTH);
}
