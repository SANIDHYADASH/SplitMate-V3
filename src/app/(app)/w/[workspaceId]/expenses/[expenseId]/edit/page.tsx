import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { PageHeader } from '@/components/shared/page-header';
import { ExpenseForm } from '@/components/features/expenses/expense-form';
import { expenseValuesFrom } from '@/components/features/expenses/expense-form-values';
import { todayIn } from '@/lib/format/date';
import { getExpense } from '@/server/queries/expenses';
import { getWorkspaceContext } from '@/server/queries/workspaces';
import { loadExpenseFormData } from '../../form-data';

export const metadata: Metadata = { title: 'Edit expense' };

export default async function EditExpensePage({
  params,
}: PageProps<'/w/[workspaceId]/expenses/[expenseId]/edit'>) {
  const { workspaceId, expenseId } = await params;
  const expensePromise = getExpense(workspaceId, expenseId);
  // One parallel batch: the form data only needs the expense to keep its archived options.
  const [ctx, expense, data] = await Promise.all([
    getWorkspaceContext(workspaceId),
    expensePromise,
    loadExpenseFormData(
      workspaceId,
      expensePromise.then((e) => ({ categoryId: e?.categoryId, paymentMethodId: e?.paymentMethodId })),
    ),
  ]);
  if (!expense) notFound();

  const detailHref = `/w/${ctx.workspace.id}/expenses/${expense.id}`;
  // Mirrors the update_expense RPC: creator, payer, or anyone with edit_any_expense.
  const canEdit =
    ctx.can.member &&
    (ctx.can.edit_any_expense ||
      expense.createdBy === ctx.userId ||
      (ctx.myParticipantId !== null && expense.paidByParticipantId === ctx.myParticipantId));
  if (!canEdit || expense.deletedAt) redirect(detailHref);

  const initial = expenseValuesFrom(expense, data.people, {
    duplicate: false,
    today: todayIn(data.prefs.timeZone),
    myParticipantId: ctx.myParticipantId,
    isActiveCategory: (id) => data.activeCategoryIds.has(id),
    isActivePaymentMethod: (id) => data.activePaymentMethodIds.has(id),
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        as="h2"
        title={expense.kind === 'income' ? 'Edit income' : 'Edit expense'}
        description={expense.title}
      />
      <ExpenseForm
        workspaceId={ctx.workspace.id}
        mode="edit"
        expenseId={expense.id}
        expectedUpdatedAt={expense.updatedAt}
        initial={initial}
        participants={data.people}
        categories={data.categories}
        paymentMethods={data.paymentMethods}
        currency={data.currency}
        canAddGuests={ctx.can.add_guests}
        cancelHref={detailHref}
      />
    </div>
  );
}
