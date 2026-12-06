'use client';

import { CheckCheck, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { useServerAction } from '@/hooks/use-server-action';
import { clearReadNotificationsAction, markAllNotificationsReadAction } from '@/server/actions/notifications';
import { useNotifications } from './notifications-provider';

export function NotificationsToolbar({ hasUnread, hasRead }: { hasUnread: boolean; hasRead: boolean }) {
  const { refresh } = useNotifications();
  const { pending, run } = useServerAction();

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={pending || !hasUnread}
        onClick={async () => {
          const result = await run(() => markAllNotificationsReadAction());
          if (result.ok) await refresh();
        }}
      >
        <CheckCheck className="size-4" /> Mark all read
      </Button>
      <ConfirmDialog
        trigger={
          <Button variant="outline" size="sm" disabled={pending || !hasRead}>
            <Trash2 className="size-4" /> Clear read
          </Button>
        }
        title="Clear read notifications?"
        description="Every notification you have already read is deleted. Unread ones stay."
        confirmLabel="Clear read"
        destructive
        pending={pending}
        onConfirm={async () => (await run(() => clearReadNotificationsAction())).ok}
      />
    </>
  );
}
