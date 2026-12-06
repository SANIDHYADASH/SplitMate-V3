import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, HandCoins, History, Scale } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AppIcon } from '@/components/shared/app-icon';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { SettleUpButton, SettleUpProvider } from '@/components/features/settlements/settle-up';
import { SettlementRowActions } from '@/components/features/settlements/settlement-row-actions';
import { Pagination } from '@/components/features/expenses/expense-list';
import { suggestSettlements } from '@/lib/domain/balances';
import { formatMoney } from '@/lib/domain/money';
import { formatDay, todayIn } from '@/lib/format/date';
import { cn } from '@/lib/utils';
import { getMyPreferences } from '@/server/queries/expenses';
import {
  getPairwiseBalances,
  getWorkspaceBalances,
  listSettlements,
  SETTLEMENT_PAGE_SIZE,
} from '@/server/queries/settlements';
import {
  getWorkspaceContext,
  listCurrencies,
  listParticipants,
  listPaymentMethods,
} from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Settle up' };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

export default async function SettlementsPage({
  params,
  searchParams,
}: PageProps<'/w/[workspaceId]/settlements'>) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const voided = first(query.show) === 'voided';
  const page = Math.max(1, Math.min(10_000, Number.parseInt(first(query.page), 10) || 1));

  const [ctx, balances, pairs, history, participants, methods, currencies, prefs] = await Promise.all([
    getWorkspaceContext(workspaceId),
    getWorkspaceBalances(workspaceId),
    getPairwiseBalances(workspaceId),
    listSettlements(workspaceId, { voided, page }),
    listParticipants(workspaceId),
    listPaymentMethods(workspaceId),
    listCurrencies(),
    getMyPreferences(),
  ]);
  const { workspace, can, myParticipantId } = ctx;
  const code = workspace.default_currency;
  const currencyRow = currencies.find((c) => c.code === code);
  const currency = { code, locale: currencyRow?.locale ?? 'en-IN', symbol: currencyRow?.symbol ?? code };
  const base = `/w/${workspace.id}/settlements`;

  const byId = new Map(participants.map((p) => [p.id, p]));
  const name = (id: string, you = 'You') =>
    id === myParticipantId ? you : (byId.get(id)?.displayName ?? 'Former participant');
  const nets = Object.fromEntries(balances.map((b) => [b.participantId, b.netMinor]));
  const suggestions = suggestSettlements(balances);
  const myNet = myParticipantId ? (nets[myParticipantId] ?? 0) : 0;
  const shown = balances.filter((b) => b.netMinor !== 0 || !byId.get(b.participantId)?.archivedAt);
  const maxAbs = Math.max(1, ...shown.map((b) => Math.abs(b.netMinor)));
  const canRecord = can.record_settlements;
  const methodById = new Map(methods.map((m) => [m.id, m]));
  const pageCount = Math.max(1, Math.ceil(history.totalCount / SETTLEMENT_PAGE_SIZE));
  const hrefFor = (p: number, v = voided) => {
    const qs = new URLSearchParams();
    if (v) qs.set('show', 'voided');
    if (p > 1) qs.set('page', String(p));
    const s = qs.toString();
    return s ? `${base}?${s}` : base;
  };

  return (
    <SettleUpProvider
      workspaceId={workspace.id}
      people={participants.map((p) => ({
        id: p.id,
        displayName: p.displayName,
        isMe: p.id === myParticipantId,
        archived: p.archivedAt !== null,
      }))}
      paymentMethods={methods.map((m) => ({
        id: m.id,
        name: m.name,
        icon: m.icon,
        archived: m.archived_at !== null,
      }))}
      nets={nets}
      currency={currency}
      today={todayIn(prefs.timeZone)}
    >
      <div className="space-y-6">
        <PageHeader
          as="h2"
          title="Settle up"
          description="Balances include every expense and recorded payment in this workspace."
          actions={
            canRecord && (
              <SettleUpButton>
                <HandCoins className="size-4" /> Record a payment
              </SettleUpButton>
            )
          }
        />

        {myParticipantId && (
          <Card
            className={cn(
              'border-l-4',
              myNet > 0 ? 'border-l-success' : myNet < 0 ? 'border-l-destructive' : 'border-l-border',
            )}
          >
            <CardHeader>
              <CardDescription>Your balance</CardDescription>
              <CardTitle
                className={cn('money text-2xl', myNet > 0 && 'text-success', myNet < 0 && 'text-destructive')}
              >
                {myNet === 0
                  ? 'All settled'
                  : myNet > 0
                    ? `You are owed ${formatMoney(myNet, currency)}`
                    : `You owe ${formatMoney(-myNet, currency)}`}
              </CardTitle>
            </CardHeader>
          </Card>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Suggested payments</CardTitle>
              <CardDescription>The fewest payments that settle everyone.</CardDescription>
            </CardHeader>
            <CardContent>
              {suggestions.length === 0 ? (
                <EmptyState
                  variant="inline"
                  icon={CheckCircle2}
                  title="Everyone is settled up"
                  description="New expenses will show who should pay whom here."
                />
              ) : (
                <ul className="space-y-2">
                  {suggestions.map((s) => (
                    <li
                      key={`${s.fromParticipantId}-${s.toParticipantId}`}
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5"
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                        <span className="truncate font-medium">{name(s.fromParticipantId)}</span>
                        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-label="pays" />
                        <span className="truncate font-medium">{name(s.toParticipantId)}</span>
                      </span>
                      <span className="money text-sm font-semibold">
                        {formatMoney(s.amountMinor, currency)}
                      </span>
                      {canRecord && (
                        <SettleUpButton
                          size="sm"
                          variant="outline"
                          prefill={{
                            fromParticipantId: s.fromParticipantId,
                            toParticipantId: s.toParticipantId,
                            amountMinor: s.amountMinor,
                          }}
                        >
                          Settle
                        </SettleUpButton>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Balances</CardTitle>
              <CardDescription>Paid minus share, adjusted for payments.</CardDescription>
            </CardHeader>
            <CardContent>
              {shown.length === 0 ? (
                <EmptyState variant="inline" icon={Scale} title="No balances yet" />
              ) : (
                <ul className="space-y-3">
                  {shown.map((b) => {
                    const p = byId.get(b.participantId);
                    const width = `${Math.round((Math.abs(b.netMinor) / maxAbs) * 100)}%`;
                    return (
                      <li key={b.participantId} className="space-y-1.5">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="min-w-0 flex-1 truncate">
                            {p?.displayName ?? 'Former participant'}
                            {b.participantId === myParticipantId && (
                              <span className="text-muted-foreground"> (you)</span>
                            )}
                            {p?.isGuest && <span className="text-muted-foreground"> · guest</span>}
                          </span>
                          <span
                            className={cn(
                              'money font-semibold',
                              b.netMinor > 0 && 'text-success',
                              b.netMinor < 0 && 'text-destructive',
                              b.netMinor === 0 && 'text-muted-foreground',
                            )}
                          >
                            {b.netMinor === 0
                              ? 'Settled'
                              : formatMoney(b.netMinor, currency, { signed: true })}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-0.5" aria-hidden>
                          <div className="flex h-1.5 justify-end overflow-hidden rounded-l-full bg-muted">
                            {b.netMinor < 0 && (
                              <div className="h-full rounded-l-full bg-destructive" style={{ width }} />
                            )}
                          </div>
                          <div className="flex h-1.5 overflow-hidden rounded-r-full bg-muted">
                            {b.netMinor > 0 && (
                              <div className="h-full rounded-r-full bg-success" style={{ width }} />
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        {pairs.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Who owes whom</CardTitle>
              <CardDescription>
                Debts between each pair of people, before simplification. Settling the suggested payments
                clears all of them.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                {pairs.map((d) => (
                  <li
                    key={`${d.fromParticipantId}-${d.toParticipantId}`}
                    className="flex items-center gap-2 border-b py-2 text-sm last:border-0 sm:[&:nth-last-child(2)]:border-0"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {name(d.fromParticipantId)} <span className="text-muted-foreground">owes</span>{' '}
                      {name(d.toParticipantId, 'you')}
                    </span>
                    <span className="money font-medium">{formatMoney(d.amountMinor, currency)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{voided ? 'Voided payments' : 'Payment history'}</CardTitle>
            <CardDescription>
              {history.totalCount === 0
                ? voided
                  ? 'Nothing voided that you can see.'
                  : 'No payments recorded yet.'
                : `${history.totalCount} ${history.totalCount === 1 ? 'payment' : 'payments'}`}
            </CardDescription>
            <CardAction>
              <Button asChild variant="ghost" size="sm">
                <Link href={hrefFor(1, !voided)}>{voided ? 'Show active' : 'Show voided'}</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {history.items.length === 0 ? (
              <EmptyState
                variant="inline"
                icon={History}
                title={voided ? 'No voided payments' : 'No payments yet'}
                description={
                  voided
                    ? 'Voided payments are visible to whoever recorded them and to admins.'
                    : 'Payments you record appear here and update everyone’s balance.'
                }
              />
            ) : (
              <ul className="-mx-2 divide-y">
                {history.items.map((s) => {
                  const method = s.paymentMethodId ? methodById.get(s.paymentMethodId) : undefined;
                  const canEdit = can.admin || (s.recordedBy === ctx.userId && can.record_settlements);
                  const summary = `${name(s.fromParticipantId)} paid ${name(s.toParticipantId, 'you')} ${formatMoney(s.amountMinor, currency)}`;
                  return (
                    <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-2 py-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-success/12 text-success">
                        {method ? (
                          <AppIcon name={method.icon} className="size-4" />
                        ) : (
                          <HandCoins className="size-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {name(s.fromParticipantId)}{' '}
                          <span className="font-normal text-muted-foreground">paid</span>{' '}
                          {name(s.toParticipantId, 'you')}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {formatDay(s.settledOn, prefs.dateFormat)}
                          {method && ` · ${method.name}`}
                          {s.notes && ` · ${s.notes}`}
                        </p>
                      </div>
                      {s.updatedAt !== s.createdAt && !voided && <Badge variant="outline">Edited</Badge>}
                      {voided && <Badge variant="secondary">Voided</Badge>}
                      <span
                        className={cn('money text-sm font-semibold', voided && 'line-through opacity-60')}
                      >
                        {formatMoney(s.amountMinor, currency)}
                      </span>
                      {canEdit && (
                        <SettlementRowActions
                          voided={voided}
                          summary={summary}
                          settlement={{
                            id: s.id,
                            updatedAt: s.updatedAt,
                            fromParticipantId: s.fromParticipantId,
                            toParticipantId: s.toParticipantId,
                            amountMinor: s.amountMinor,
                            settledOn: s.settledOn,
                            paymentMethodId: s.paymentMethodId,
                            notes: s.notes,
                          }}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-4">
              <Pagination page={page} pageCount={pageCount} hrefFor={(p) => hrefFor(p)} />
            </div>
          </CardContent>
        </Card>
      </div>
    </SettleUpProvider>
  );
}
