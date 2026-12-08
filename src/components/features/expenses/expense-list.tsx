import Link from 'next/link';
import { ChevronLeft, ChevronRight, Paperclip } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AppIcon } from '@/components/shared/app-icon';
import { formatMoney, type CurrencyFormat } from '@/lib/domain/money';
import { formatDay } from '@/lib/format/date';
import { cn } from '@/lib/utils';
import type { ExpenseListItem } from '@/server/queries/expenses';

export type CategoryLook = { name: string; icon: string; color: string };

const INCOME_LOOK: CategoryLook = { name: 'Income', icon: 'banknote', color: 'var(--success)' };

/** The entry's category, or the generic income look for uncategorised income. */
export function entryLook(
  e: { kind: 'expense' | 'income'; categoryId: string | null },
  categories: Map<string, CategoryLook>,
): CategoryLook | undefined {
  const category = e.categoryId ? categories.get(e.categoryId) : undefined;
  return category ?? (e.kind === 'income' ? INCOME_LOOK : undefined);
}

export function CategoryIcon({
  category,
  className,
}: {
  category: CategoryLook | undefined;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-md text-white shadow-[inset_0_0_0_1px_rgb(0_0_0/0.06)]',
        className,
      )}
      style={{ backgroundColor: category?.color ?? 'var(--muted-foreground)' }}
      title={category?.name}
    >
      <AppIcon name={category?.icon ?? 'tag'} className="size-4" />
    </span>
  );
}

export function ExpenseList({
  items,
  basePath,
  currency,
  dateFormat,
  categories,
  names,
  myParticipantId,
}: {
  items: ExpenseListItem[];
  basePath: string;
  currency: CurrencyFormat;
  dateFormat: string;
  categories: Map<string, CategoryLook>;
  names: Map<string, string>;
  myParticipantId: string | null;
}) {
  const payer = (id: string) => (id === myParticipantId ? 'You' : (names.get(id) ?? 'Unknown'));
  const share = (e: ExpenseListItem) =>
    e.myShareMinor !== null ? formatMoney(e.myShareMinor, currency) : '—';
  const amount = (e: ExpenseListItem) =>
    e.kind === 'income' ? `+${formatMoney(e.amountMinor, currency)}` : formatMoney(e.amountMinor, currency);

  return (
    <>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-elev-1 md:hidden">
        {items.map((e) => (
          <li key={e.id}>
            <Link
              href={`${basePath}/${e.id}`}
              className="flex items-center gap-3 px-3.5 py-3 transition-colors hover:bg-muted/50 active:bg-muted"
            >
              <CategoryIcon category={entryLook(e, categories)} className="size-10 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                  <span className="truncate">{e.title}</span>
                  {e.receiptCount > 0 && (
                    <Paperclip
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-label="Has receipts"
                    />
                  )}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatDay(e.expenseDate, dateFormat)} · {payer(e.paidByParticipantId)}{' '}
                  {e.kind === 'income' ? 'received' : 'paid'}
                  {e.deletedAt && (
                    <Badge variant="danger" className="ml-1 px-1.5 py-0 text-[10px]">
                      Deleted
                    </Badge>
                  )}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className={cn('money text-sm font-semibold', e.kind === 'income' && 'text-success')}>
                  {amount(e)}
                </p>
                {e.myShareMinor !== null && (
                  <p className="money text-xs text-muted-foreground">you {share(e)}</p>
                )}
              </div>
            </Link>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-hidden rounded-xl border bg-card shadow-elev-2 md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-32 pl-4">Date</TableHead>
              <TableHead>Entry</TableHead>
              <TableHead>Paid by</TableHead>
              <TableHead className="text-right">Your share</TableHead>
              <TableHead className="pr-4 text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((e) => {
              const category = entryLook(e, categories);
              return (
                <TableRow key={e.id} className="relative">
                  <TableCell className="pl-4 whitespace-nowrap text-muted-foreground">
                    {formatDay(e.expenseDate, dateFormat)}
                  </TableCell>
                  <TableCell className="max-w-0 w-full">
                    <div className="flex items-center gap-3">
                      <CategoryIcon category={category} className="size-8 rounded-lg" />
                      <div className="min-w-0">
                        <Link
                          href={`${basePath}/${e.id}`}
                          className="block truncate font-medium after:absolute after:inset-0 hover:underline"
                        >
                          {e.title}
                        </Link>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          {category?.name ?? 'Uncategorised'} · {e.participantCount}{' '}
                          {e.participantCount === 1 ? 'person' : 'people'}
                          {e.receiptCount > 0 && (
                            <>
                              {' '}
                              · <Paperclip className="size-3" aria-hidden /> {e.receiptCount}
                            </>
                          )}
                        </span>
                      </div>
                      {e.kind === 'income' && <Badge variant="success">Income</Badge>}
                      {e.deletedAt && <Badge variant="danger">Deleted</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {payer(e.paidByParticipantId)}
                    {e.kind === 'income' && <span className="text-muted-foreground"> received</span>}
                  </TableCell>
                  <TableCell className="money text-right whitespace-nowrap text-muted-foreground">
                    {share(e)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      'money pr-4 text-right font-semibold whitespace-nowrap',
                      e.kind === 'income' && 'text-success',
                    )}
                  >
                    {amount(e)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

export function Pagination({
  page,
  pageCount,
  hrefFor,
}: {
  page: number;
  pageCount: number;
  hrefFor: (page: number) => string;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-2">
      <Button asChild={page > 1} variant="outline" size="sm" disabled={page <= 1}>
        {page > 1 ? (
          <Link href={hrefFor(page - 1)} scroll={false}>
            <ChevronLeft className="size-4" /> Previous
          </Link>
        ) : (
          <span>
            <ChevronLeft className="size-4" /> Previous
          </span>
        )}
      </Button>
      <span className="text-sm text-muted-foreground tabular-nums">
        Page {page} of {pageCount}
      </span>
      <Button asChild={page < pageCount} variant="outline" size="sm" disabled={page >= pageCount}>
        {page < pageCount ? (
          <Link href={hrefFor(page + 1)} scroll={false}>
            Next <ChevronRight className="size-4" />
          </Link>
        ) : (
          <span>
            Next <ChevronRight className="size-4" />
          </span>
        )}
      </Button>
    </nav>
  );
}
