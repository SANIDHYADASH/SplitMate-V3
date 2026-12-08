import type { Metadata } from 'next';
import Link from 'next/link';
import { Plus, ReceiptText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { ExpenseFiltersBar } from '@/components/features/expenses/expense-filters';
import { ExpenseList, Pagination } from '@/components/features/expenses/expense-list';
import { formatMoney } from '@/lib/domain/money';
import { EXPENSE_PAGE_SIZE, expenseFiltersToParams, parseExpenseFilters } from '@/lib/validation/expenses';
import { getMyPreferences, listExpenses } from '@/server/queries/expenses';
import {
  getWorkspaceContext,
  listCategories,
  listCurrencies,
  listParticipants,
  listPaymentMethods,
} from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Expenses' };

export default async function ExpensesPage({ params, searchParams }: PageProps<'/w/[workspaceId]/expenses'>) {
  const { workspaceId } = await params;
  const filters = parseExpenseFilters(await searchParams);
  const [ctx, list, participants, categories, methods, currencies, prefs] = await Promise.all([
    getWorkspaceContext(workspaceId),
    listExpenses(workspaceId, filters),
    listParticipants(workspaceId),
    listCategories(workspaceId),
    listPaymentMethods(workspaceId),
    listCurrencies(),
    getMyPreferences(),
  ]);

  const base = `/w/${ctx.workspace.id}/expenses`;
  const code = ctx.workspace.default_currency;
  const currency = { code, locale: currencies.find((c) => c.code === code)?.locale ?? 'en-IN' };
  const pageCount = Math.max(1, Math.ceil(list.totalCount / EXPENSE_PAGE_SIZE));
  const query = expenseFiltersToParams(filters);
  const filtered = query.size > 0;
  const hrefFor = (page: number) => {
    const p = new URLSearchParams(query);
    if (page > 1) p.set('page', String(page));
    const qs = p.toString();
    return qs ? `${base}?${qs}` : base;
  };

  const n = list.totalCount;
  const scope = filtered ? ' matching' : ' in total';
  const summary =
    n === 0
      ? undefined
      : list.totalIncomeMinor === 0
        ? `${n} ${n === 1 ? 'expense' : 'expenses'} · ${formatMoney(list.totalAmountMinor, currency)}${scope}`
        : `${n} ${n === 1 ? 'entry' : 'entries'} · ${formatMoney(list.totalAmountMinor, currency)} spent · ${formatMoney(list.totalIncomeMinor, currency)} income${scope}`;

  const addButton = ctx.can.member && (
    <Button asChild>
      <Link href={`${base}/new`}>
        <Plus className="size-4" /> Add expense
      </Link>
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader as="h2" title="Expenses" description={summary} />

      <ExpenseFiltersBar
        basePath={base}
        filters={filters}
        categories={categories.map((c) => ({
          id: c.id,
          name: c.archived_at ? `${c.name} (archived)` : c.name,
        }))}
        people={participants.map((p) => ({
          id: p.id,
          name: `${p.displayName}${p.id === ctx.myParticipantId ? ' (you)' : ''}${p.archivedAt ? ' (archived)' : ''}`,
        }))}
        paymentMethods={methods.map((m) => ({
          id: m.id,
          name: m.archived_at ? `${m.name} (archived)` : m.name,
        }))}
      />

      {list.items.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title={filtered ? 'No matching expenses' : 'No expenses yet'}
          description={
            filtered
              ? 'Try a different search or clear the filters.'
              : 'Add the first shared expense and SplitMate works out who owes what.'
          }
          action={filtered ? undefined : addButton}
        />
      ) : (
        <>
          <ExpenseList
            items={list.items}
            basePath={base}
            currency={currency}
            dateFormat={prefs.dateFormat}
            categories={
              new Map(categories.map((c) => [c.id, { name: c.name, icon: c.icon, color: c.color }]))
            }
            names={new Map(participants.map((p) => [p.id, p.displayName]))}
            myParticipantId={ctx.myParticipantId}
          />
          <Pagination page={filters.page} pageCount={pageCount} hrefFor={hrefFor} />
        </>
      )}
    </div>
  );
}
