/** Which workspaces a report covers (pure; shared by the report page, the export route and tests). */

export type ReportWorkspace = { id: string; name: string; currency: string; archived: boolean };

export type ReportScope =
  | { kind: 'workspace'; workspace: ReportWorkspace }
  | {
      kind: 'all';
      /** Reportable workspaces in the selected currency. */
      workspaces: ReportWorkspace[];
      currency: string;
      /** Currencies the caller has reportable workspaces in, most used first. */
      currencies: Array<{ code: string; workspaceCount: number }>;
    };

/** One of the caller's workspaces, flagged with whether they may view its reports. */
export type MyReportWorkspace = ReportWorkspace & { canReport: boolean };

export type ScopeResolution =
  | { status: 'ok'; scope: ReportScope }
  /** A member without report access. */
  | { status: 'denied'; workspace: ReportWorkspace }
  /** Not one of the caller's workspaces. */
  | { status: 'not-found' }
  /** No workspace to report on at all. */
  | { status: 'empty' };

const toReportWorkspace = ({ id, name, currency, archived }: MyReportWorkspace): ReportWorkspace => ({
  id,
  name,
  currency,
  archived,
});

/**
 * One workspace when `workspaceId` is set, otherwise every reportable workspace in one currency (amounts are
 * never converted, D1); without a valid requested currency the most used one is picked.
 */
export function resolveReportScope(
  workspaces: MyReportWorkspace[],
  opts: { workspaceId: string | null; currency: string | null; preferredCurrency: string },
): ScopeResolution {
  if (opts.workspaceId) {
    const workspace = workspaces.find((w) => w.id === opts.workspaceId);
    if (!workspace) return { status: 'not-found' };
    return workspace.canReport
      ? { status: 'ok', scope: { kind: 'workspace', workspace: toReportWorkspace(workspace) } }
      : { status: 'denied', workspace: toReportWorkspace(workspace) };
  }
  const reportable = workspaces.filter((w) => w.canReport);
  if (reportable.length === 0) return { status: 'empty' };
  const counts = new Map<string, number>();
  for (const w of reportable) counts.set(w.currency, (counts.get(w.currency) ?? 0) + 1);
  const currencies = [...counts]
    .map(([code, workspaceCount]) => ({ code, workspaceCount }))
    .sort(
      (a, b) =>
        b.workspaceCount - a.workspaceCount ||
        Number(b.code === opts.preferredCurrency) - Number(a.code === opts.preferredCurrency) ||
        a.code.localeCompare(b.code),
    );
  const currency = opts.currency && counts.has(opts.currency) ? opts.currency : currencies[0]!.code;
  return {
    status: 'ok',
    scope: {
      kind: 'all',
      workspaces: reportable
        .filter((w) => w.currency === currency)
        .map(toReportWorkspace)
        .sort((a, b) => a.name.localeCompare(b.name)),
      currency,
      currencies,
    },
  };
}
