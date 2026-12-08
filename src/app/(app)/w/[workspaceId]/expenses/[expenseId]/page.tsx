import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ExpenseActions } from '@/components/features/expenses/expense-actions';
import { ExpenseHistory } from '@/components/features/expenses/expense-history';
import { CategoryIcon, entryLook } from '@/components/features/expenses/expense-list';
import { ReceiptsPanel } from '@/components/features/expenses/receipts-panel';
import { ProgressMeter } from '@/components/shared/progress-meter';
import { shareOf } from '@/lib/domain/insights';
import { formatMoney, minorToInput, type CurrencyFormat } from '@/lib/domain/money';
import { SPLIT_METHOD_LABELS, type SplitMethod } from '@/lib/domain/splits';
import { formatDateTime, formatDay } from '@/lib/format/date';
import { initials } from '@/lib/format/text';
import { cn } from '@/lib/utils';
import {
  getExpense,
  getExpenseHistory,
  getMyPreferences,
  type ExpenseSplitRow,
} from '@/server/queries/expenses';
import {
  getWorkspaceContext,
  listCategories,
  listCurrencies,
  listParticipants,
  listPaymentMethods,
} from '@/server/queries/workspaces';

export async function generateMetadata({
  params,
}: PageProps<'/w/[workspaceId]/expenses/[expenseId]'>): Promise<Metadata> {
  const { workspaceId, expenseId } = await params;
  const expense = await getExpense(workspaceId, expenseId);
  return { title: expense?.title ?? 'Expense' };
}

function splitInput(method: SplitMethod, s: ExpenseSplitRow, currency: CurrencyFormat): string | null {
  if (method === 'percentage' && s.inputPercentBp !== null) return `${minorToInput(s.inputPercentBp)}%`;
  if (method === 'shares' && s.inputShares !== null)
    return `${s.inputShares} ${s.inputShares === 1 ? 'share' : 'shares'}`;
  if (method === 'adjustment' && s.inputAdjustmentMinor) {
    const sign = s.inputAdjustmentMinor > 0 ? '+' : '−';
    return `${sign}${formatMoney(Math.abs(s.inputAdjustmentMinor), currency)}`;
  }
  return null;
}

export default async function ExpenseDetailPage({
  params,
}: PageProps<'/w/[workspaceId]/expenses/[expenseId]'>) {
  const { workspaceId, expenseId } = await params;
  // Started with the rest; its "not found" error only matters once the expense is known to exist.
  const historyPromise = getExpenseHistory(expenseId);
  historyPromise.catch(() => {});
  const [ctx, expense, participants, categories, methods, currencies, prefs] = await Promise.all([
    getWorkspaceContext(workspaceId),
    getExpense(workspaceId, expenseId),
    listParticipants(workspaceId),
    listCategories(workspaceId),
    listPaymentMethods(workspaceId),
    listCurrencies(),
    getMyPreferences(),
  ]);
  if (!expense) notFound();
  const history = await historyPromise;

  const base = `/w/${ctx.workspace.id}/expenses`;
  const code = ctx.workspace.default_currency;
  const currency: CurrencyFormat = {
    code,
    locale: currencies.find((c) => c.code === code)?.locale ?? 'en-IN',
  };
  const money = (minor: number) => formatMoney(minor, currency);

  const names = new Map(participants.map((p) => [p.id, p.displayName]));
  const userNames = new Map(
    participants.filter((p) => p.userId).map((p) => [p.userId as string, p.displayName]),
  );
  const person = (participantId: string) =>
    participantId === ctx.myParticipantId ? 'You' : (names.get(participantId) ?? 'Unknown');
  const user = (userId: string | null) =>
    userId === null
      ? 'Someone'
      : userId === ctx.userId
        ? 'You'
        : (userNames.get(userId) ?? 'A former member');

  const category = categories.find((c) => c.id === expense.categoryId);
  const income = expense.kind === 'income';
  const method = methods.find((m) => m.id === expense.paymentMethodId);
  const payer = participants.find((p) => p.id === expense.paidByParticipantId);
  const onBehalf = payer?.userId !== expense.createdBy;
  const myShare = expense.splits.find((s) => s.participantId === ctx.myParticipantId)?.shareMinor ?? null;

  const deleted = expense.deletedAt !== null;
  const canEdit =
    !deleted &&
    ctx.can.member &&
    (ctx.can.edit_any_expense ||
      expense.createdBy === ctx.userId ||
      (ctx.myParticipantId !== null && expense.paidByParticipantId === ctx.myParticipantId));
  const canDelete = ctx.can.admin || (expense.createdBy === ctx.userId && ctx.can.delete_own_expense);

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href={base}>
          <ArrowLeft className="size-4" /> All expenses
        </Link>
      </Button>

      {deleted && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <Trash2 className="size-4 shrink-0" />
          Deleted by {user(expense.deletedBy)} on{' '}
          {formatDateTime(expense.deletedAt as string, prefs.dateFormat, prefs.timeZone)}. It no longer counts
          towards balances.
        </div>
      )}

      <div className="flex flex-col gap-5 rounded-2xl border bg-card p-5 shadow-elev-2 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-start gap-4">
          <CategoryIcon
            category={entryLook(
              expense,
              new Map(categories.map((c) => [c.id, { name: c.name, icon: c.icon, color: c.color }])),
            )}
            className="size-12 rounded-xl [&_svg]:size-5"
          />
          <div className="min-w-0 space-y-2">
            <h2 className="text-lg font-semibold break-words">{expense.title}</h2>
            <p
              className={cn(
                'money text-[2rem] leading-none font-semibold sm:text-4xl',
                income && 'text-success',
              )}
            >
              {income ? '+' : ''}
              {money(expense.amountMinor)}
            </p>
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
              {income && <Badge variant="success">Income</Badge>}
              <span>{formatDay(expense.expenseDate, prefs.dateFormat)}</span>
              {(category || !income) && (
                <>
                  <span aria-hidden>·</span>
                  <span>{category?.name ?? 'Uncategorised'}</span>
                </>
              )}
              {method && (
                <>
                  <span aria-hidden>·</span>
                  <span>{method.name}</span>
                </>
              )}
              {deleted && (
                <Badge variant="danger" className="ml-1">
                  Deleted
                </Badge>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExpenseActions
            workspaceId={ctx.workspace.id}
            expenseId={expense.id}
            title={expense.title}
            deleted={deleted}
            canEdit={canEdit}
            canDelete={canDelete}
            canDuplicate={ctx.can.member && !deleted}
          />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{income ? 'Shared with' : 'Split'}</CardTitle>
              <CardDescription>
                {income ? 'Received by' : 'Paid by'}{' '}
                <span className="font-medium text-foreground">{person(expense.paidByParticipantId)}</span>
                {onBehalf && <> · recorded by {user(expense.createdBy)}</>} ·{' '}
                {SPLIT_METHOD_LABELS[expense.splitMethod]}
                {myShare !== null && (
                  <>
                    {' '}
                    · your share <span className="font-medium text-foreground">{money(myShare)}</span>
                  </>
                )}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-4">
                {expense.splits.map((s) => {
                  const input = splitInput(expense.splitMethod, s, currency);
                  const p = participants.find((x) => x.id === s.participantId);
                  const name = person(s.participantId);
                  return (
                    <li key={s.participantId} className="flex items-center gap-3">
                      <span
                        aria-hidden
                        className={cn(
                          'flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                          s.participantId === ctx.myParticipantId
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {initials(names.get(s.participantId) ?? name)}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm font-medium">
                            {name}
                            {p?.isGuest && (
                              <Badge variant="outline" className="ml-2">
                                Guest
                              </Badge>
                            )}
                            {s.participantId === expense.paidByParticipantId && (
                              <Badge variant="soft" className="ml-2">
                                {income ? 'Received' : 'Paid'}
                              </Badge>
                            )}
                          </span>
                          {input && (
                            <span className="text-xs text-muted-foreground tabular-nums">{input}</span>
                          )}
                          <span className="money w-24 text-right text-sm font-semibold sm:w-28">
                            {money(s.shareMinor)}
                          </span>
                        </div>
                        <ProgressMeter
                          value={s.shareMinor}
                          max={expense.amountMinor}
                          label={`${name}: ${shareOf(s.shareMinor, expense.amountMinor)}% of the total`}
                          tone={s.participantId === ctx.myParticipantId ? 'primary' : 'muted'}
                          size="sm"
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          {(expense.description || expense.notes) && (
            <Card>
              <CardContent className="space-y-4">
                {expense.description && (
                  <div className="space-y-1">
                    <h3 className="text-sm font-medium">Description</h3>
                    <p className="text-sm break-words whitespace-pre-line text-muted-foreground">
                      {expense.description}
                    </p>
                  </div>
                )}
                {expense.notes && (
                  <div className="space-y-1">
                    <h3 className="text-sm font-medium">Notes</h3>
                    <p className="text-sm break-words whitespace-pre-line text-muted-foreground">
                      {expense.notes}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Receipts</CardTitle>
            </CardHeader>
            <CardContent>
              <ReceiptsPanel
                workspaceId={ctx.workspace.id}
                expenseId={expense.id}
                canUpload={canEdit}
                receipts={expense.receipts.map((r) => ({
                  id: r.id,
                  fileName: r.fileName,
                  mimeType: r.mimeType,
                  sizeBytes: r.sizeBytes,
                  url: r.url,
                  canDelete: (r.uploadedBy === ctx.userId && canEdit) || ctx.can.admin,
                }))}
              />
            </CardContent>
          </Card>
        </div>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">History</CardTitle>
            <CardDescription>
              Added by {user(expense.createdBy)} ·{' '}
              {formatDateTime(expense.createdAt, prefs.dateFormat, prefs.timeZone)}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ExpenseHistory
              entries={history}
              lookups={{
                currency,
                dateFormat: prefs.dateFormat,
                timeZone: prefs.timeZone,
                myUserId: ctx.userId,
                participants: names,
                categories: new Map(categories.map((c) => [c.id, c.name])),
                paymentMethods: new Map(methods.map((m) => [m.id, m.name])),
              }}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
