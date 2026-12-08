import 'server-only';
import type { FormParticipant } from '@/components/features/expenses/expense-form-values';
import { getMyPreferences } from '@/server/queries/expenses';
import {
  getWorkspaceContext,
  listCategories,
  listCurrencies,
  listParticipants,
  listPaymentMethods,
} from '@/server/queries/workspaces';

type Option = { id: string; name: string; icon: string; color?: string; archived: boolean };
type Keep = { categoryId?: string | null; paymentMethodId?: string | null };

/**
 * Everything the expense form needs. Archived categories/methods are only offered when the
 * expense being edited already uses them (`keep`, which may still be loading).
 */
export async function loadExpenseFormData(workspaceId: string, keepInput: Keep | Promise<Keep> = {}) {
  const [ctx, participants, categories, methods, currencies, prefs, keep] = await Promise.all([
    getWorkspaceContext(workspaceId),
    listParticipants(workspaceId),
    listCategories(workspaceId),
    listPaymentMethods(workspaceId),
    listCurrencies(),
    getMyPreferences(),
    keepInput,
  ]);
  const code = ctx.workspace.default_currency;
  const currency = currencies.find((c) => c.code === code);

  const people: FormParticipant[] = participants.map((p) => ({
    id: p.id,
    displayName: p.displayName,
    isGuest: p.isGuest,
    isMe: p.id === ctx.myParticipantId,
    archived: p.archivedAt !== null,
  }));
  const categoryOptions: Option[] = categories
    .filter((c) => c.archived_at === null || c.id === keep.categoryId)
    .map((c) => ({ id: c.id, name: c.name, icon: c.icon, color: c.color, archived: c.archived_at !== null }));
  const methodOptions: Option[] = methods
    .filter((m) => m.archived_at === null || m.id === keep.paymentMethodId)
    .map((m) => ({ id: m.id, name: m.name, icon: m.icon, archived: m.archived_at !== null }));

  return {
    ctx,
    prefs,
    people,
    categories: categoryOptions,
    paymentMethods: methodOptions,
    activeCategoryIds: new Set(categories.filter((c) => c.archived_at === null).map((c) => c.id)),
    activePaymentMethodIds: new Set(methods.filter((m) => m.archived_at === null).map((m) => m.id)),
    currency: { code, locale: currency?.locale ?? 'en-IN', symbol: currency?.symbol ?? code },
  };
}
