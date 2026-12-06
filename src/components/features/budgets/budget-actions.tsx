'use client';

import { useRouter } from 'next/navigation';
import { Archive, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { useServerAction } from '@/hooks/use-server-action';
import { archiveBudgetAction, deleteBudgetAction, restoreBudgetAction } from '@/server/actions/budgets';
import { BudgetFormDialog, type BudgetWorkspaceOption, type EditableBudget } from './budget-form-dialog';

export function BudgetActions({
  budget,
  archived,
  workspaces,
  personalCurrencySymbol,
  today,
  listHref,
}: {
  budget: EditableBudget;
  archived: boolean;
  workspaces: BudgetWorkspaceOption[];
  personalCurrencySymbol: string;
  today: string;
  /** Where to go after deleting. */
  listHref: string;
}) {
  const router = useRouter();
  const { pending, run } = useServerAction();

  return (
    <div className="flex flex-wrap items-center gap-2">
      {archived ? (
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={async () => {
            await run(() => restoreBudgetAction(budget.id));
          }}
        >
          <RotateCcw className="size-4" /> Restore
        </Button>
      ) : (
        <>
          <BudgetFormDialog
            mode={{ kind: 'edit', budget }}
            workspaces={workspaces}
            personalCurrencySymbol={personalCurrencySymbol}
            today={today}
            trigger={
              <Button variant="outline" size="sm">
                <Pencil className="size-4" /> Edit
              </Button>
            }
          />
          <ConfirmDialog
            trigger={
              <Button variant="outline" size="sm">
                <Archive className="size-4" /> Archive
              </Button>
            }
            title="Archive this budget?"
            description={
              <>
                <p>It stops tracking spending and sending alerts. Its history is kept.</p>
                <p>You can restore it at any time.</p>
              </>
            }
            confirmLabel="Archive budget"
            pending={pending}
            onConfirm={async () => (await run(() => archiveBudgetAction(budget.id))).ok}
          />
        </>
      )}
      <ConfirmDialog
        trigger={
          <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive">
            <Trash2 className="size-4" /> Delete
          </Button>
        }
        title="Delete this budget?"
        description={
          <>
            <p>“{budget.name}” and its alert history are removed permanently. Expenses are not affected.</p>
            <p>Archive it instead if you may need it again.</p>
          </>
        }
        confirmLabel="Delete budget"
        destructive
        pending={pending}
        onConfirm={async () => {
          const result = await run(() => deleteBudgetAction(budget.id));
          if (result.ok) router.replace(listHref);
          return result.ok;
        }}
      />
    </div>
  );
}
