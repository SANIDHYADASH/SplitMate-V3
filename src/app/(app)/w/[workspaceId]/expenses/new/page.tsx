import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/shared/page-header';
import { ExpenseForm } from '@/components/features/expenses/expense-form';
import { expenseValuesFrom, newExpenseValues } from '@/components/features/expenses/expense-form-values';
import { todayIn } from '@/lib/format/date';
import { uuidSchema } from '@/lib/validation/workspaces';
import { getExpense } from '@/server/queries/expenses';
import { loadExpenseFormData } from '../form-data';

export const metadata: Metadata = { title: 'Add expense' };

export default async function NewExpensePage({
  params,
  searchParams,
}: PageProps<'/w/[workspaceId]/expenses/new'>) {
  const { workspaceId } = await params;
  const { from, kind } = await searchParams;
  const income = kind === 'income';
  const sourceId = typeof from === 'string' && uuidSchema.safeParse(from).success ? from : null;
  const [data, source] = await Promise.all([
    loadExpenseFormData(workspaceId),
    sourceId ? getExpense(workspaceId, sourceId) : Promise.resolve(null),
  ]);
  const { ctx, prefs, people } = data;
  const base = `/w/${ctx.workspace.id}/expenses`;
  if (!ctx.can.member) redirect(base);

  const today = todayIn(prefs.timeZone);
  const initial =
    source && !source.deletedAt
      ? expenseValuesFrom(source, people, {
          duplicate: true,
          today,
          myParticipantId: ctx.myParticipantId,
          isActiveCategory: (id) => data.activeCategoryIds.has(id),
          isActivePaymentMethod: (id) => data.activePaymentMethodIds.has(id),
        })
      : newExpenseValues(people, ctx.myParticipantId, today, income ? 'income' : 'expense');
  const noun = source ? source.kind : income ? 'income' : 'expense';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        as="h2"
        title={source ? `Duplicate ${noun}` : `Add ${noun}`}
        description={
          source
            ? `A copy of “${source.title}” dated today. Change anything before saving.`
            : noun === 'income'
              ? 'Record who received the money and who it belongs to.'
              : 'Record who paid and how the cost is shared.'
        }
      />
      <ExpenseForm
        workspaceId={ctx.workspace.id}
        mode="create"
        initial={initial}
        participants={people}
        categories={data.categories}
        paymentMethods={data.paymentMethods}
        currency={data.currency}
        canAddGuests={ctx.can.add_guests}
        cancelHref={source ? `${base}/${source.id}` : base}
      />
    </div>
  );
}
