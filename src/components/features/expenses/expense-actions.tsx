'use client';

import Link from 'next/link';
import { Copy, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { useServerAction } from '@/hooks/use-server-action';
import { deleteExpenseAction, restoreExpenseAction } from '@/server/actions/expenses';

export function ExpenseActions({
  workspaceId,
  expenseId,
  title,
  deleted,
  canEdit,
  canDelete,
  canDuplicate,
}: {
  workspaceId: string;
  expenseId: string;
  title: string;
  deleted: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canDuplicate: boolean;
}) {
  const { pending, run } = useServerAction();
  const base = `/w/${workspaceId}/expenses`;

  if (deleted) {
    return canDelete ? (
      <Button
        variant="outline"
        disabled={pending}
        onClick={async () => {
          await run(() => restoreExpenseAction(expenseId));
        }}
      >
        <RotateCcw className="size-4" /> Restore
      </Button>
    ) : null;
  }

  return (
    <>
      {canEdit && (
        <Button asChild>
          <Link href={`${base}/${expenseId}/edit`}>
            <Pencil className="size-4" /> Edit
          </Link>
        </Button>
      )}
      {canDuplicate && (
        <Button asChild variant="outline">
          <Link href={`${base}/new?from=${expenseId}`}>
            <Copy className="size-4" /> Duplicate
          </Link>
        </Button>
      )}
      {canDelete && (
        <ConfirmDialog
          trigger={
            <Button variant="outline" className="text-destructive hover:text-destructive">
              <Trash2 className="size-4" /> Delete
            </Button>
          }
          title="Delete this expense?"
          description={
            <>
              <p>“{title}” will no longer count towards balances, budgets or reports.</p>
              <p>You can restore it later from the deleted expenses list.</p>
            </>
          }
          confirmLabel="Delete expense"
          destructive
          pending={pending}
          onConfirm={async () => {
            // Redirects to the expense list on success; the list arrives with the action response.
            const result = await run(() => deleteExpenseAction(workspaceId, expenseId), {
              redirectToast: 'Expense deleted. You can restore it from the deleted list.',
            });
            return result.ok;
          }}
        />
      )}
    </>
  );
}
