'use client';

import { Pencil, RotateCcw, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { useServerAction } from '@/hooks/use-server-action';
import { restoreSettlementAction, voidSettlementAction } from '@/server/actions/settlements';
import { useSettleUp, type EditableSettlement } from './settle-up';

export function SettlementRowActions({
  settlement,
  voided,
  summary,
}: {
  settlement: EditableSettlement;
  voided: boolean;
  /** "Meera paid Olivia ₹500" – used in the confirmation. */
  summary: string;
}) {
  const { open } = useSettleUp();
  const { pending, run } = useServerAction();

  if (voided) {
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={async () => {
          await run(() => restoreSettlementAction(settlement.id));
        }}
      >
        <RotateCcw className="size-4" /> Restore
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Edit settlement"
        onClick={() => open({ kind: 'edit', settlement })}
      >
        <Pencil className="size-4" />
      </Button>
      <ConfirmDialog
        trigger={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Void settlement"
            className="text-destructive hover:text-destructive"
          >
            <Undo2 className="size-4" />
          </Button>
        }
        title="Void this settlement?"
        description={
          <>
            <p>{summary} will no longer count towards balances.</p>
            <p>You can restore it later from the voided list.</p>
          </>
        }
        confirmLabel="Void settlement"
        destructive
        pending={pending}
        onConfirm={async () => (await run(() => voidSettlementAction(settlement.id))).ok}
      />
    </div>
  );
}
