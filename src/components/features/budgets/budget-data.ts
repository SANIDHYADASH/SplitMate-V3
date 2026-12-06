import 'server-only';
import type { CurrencyFormat } from '@/lib/domain/money';
import { todayIn, type DateFormat } from '@/lib/format/date';
import { getMyPreferences } from '@/server/queries/expenses';
import { listCategoriesByWorkspace, type BudgetCategory } from '@/server/queries/budgets';
import { listCurrencies, listMyWorkspaces, type WorkspaceSummary } from '@/server/queries/workspaces';
import type { BudgetWorkspaceOption } from './budget-form-dialog';

export type BudgetCurrency = CurrencyFormat & { symbol: string };

export type BudgetEnv = {
  today: string;
  timeZone: string;
  dateFormat: DateFormat;
  workspaces: Map<string, WorkspaceSummary>;
  categories: Map<string, BudgetCategory[]>;
  /** Workspaces new budgets can use (active, not archived) with their categories. */
  workspaceOptions: BudgetWorkspaceOption[];
  personalCurrency: BudgetCurrency;
  /** Display currency of a budget: its workspace's currency, or my preferred one across workspaces. */
  currencyFor: (workspaceId: string | null) => BudgetCurrency;
};

/** Everything budget pages need besides the budgets themselves. */
export async function loadBudgetEnv(): Promise<BudgetEnv> {
  const [prefs, workspaces, currencies] = await Promise.all([
    getMyPreferences(),
    listMyWorkspaces(),
    listCurrencies(),
  ]);
  const categories = await listCategoriesByWorkspace(workspaces.map((w) => w.id));
  const toCurrency = (code: string): BudgetCurrency => {
    const row = currencies.find((c) => c.code === code);
    return { code, locale: row?.locale ?? 'en-IN', symbol: row?.symbol ?? code };
  };
  const byId = new Map(workspaces.map((w) => [w.id, w]));
  const personalCurrency = toCurrency(prefs.currency);

  return {
    today: todayIn(prefs.timeZone),
    timeZone: prefs.timeZone,
    dateFormat: prefs.dateFormat,
    workspaces: byId,
    categories,
    workspaceOptions: workspaces
      .filter((w) => w.archivedAt === null)
      .map((w) => ({
        id: w.id,
        name: w.name,
        currencySymbol: toCurrency(w.defaultCurrency).symbol,
        categories: categories.get(w.id) ?? [],
      })),
    personalCurrency,
    currencyFor: (workspaceId) => {
      const w = workspaceId ? byId.get(workspaceId) : undefined;
      return w ? toCurrency(w.defaultCurrency) : personalCurrency;
    },
  };
}
