import type { Metadata } from 'next';
import { Info } from 'lucide-react';
import { NotificationPreferences } from '@/components/features/notifications/notification-preferences';
import { getDisabledNotificationTypes } from '@/server/queries/notifications';

export const metadata: Metadata = { title: 'Notification settings' };

export default async function NotificationSettingsPage() {
  const disabled = await getDisabledNotificationTypes();
  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 rounded-xl border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        Choose which in-app notifications you receive. Changes apply to new activity; the ones you already
        have stay in your inbox.
      </p>
      <NotificationPreferences disabled={disabled} />
    </div>
  );
}
