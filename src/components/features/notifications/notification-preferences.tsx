'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import {
  NOTIFICATION_TYPE_KEYS,
  NOTIFICATION_TYPES,
  type NotificationGroup,
  type NotificationType,
} from '@/lib/notifications';
import { setNotificationPreferenceAction } from '@/server/actions/notifications';
import { NotificationIcon } from './notification-icon';

const GROUP_DESCRIPTIONS: Record<NotificationGroup, string> = {
  Workspaces: 'Membership, invitations and workspace changes.',
  Expenses: 'Expenses you paid for or share in.',
  'Settle up': 'Payments between you and others.',
  Budgets: 'Alerts from your personal and workspace budgets.',
};

export function NotificationPreferences({ disabled }: { disabled: NotificationType[] }) {
  const [off, setOff] = useState(() => new Set(disabled));
  const [saving, setSaving] = useState<NotificationType | null>(null);
  const [, startTransition] = useTransition();

  const toggle = (type: NotificationType, enabled: boolean) => {
    const previous = new Set(off);
    const next = new Set(off);
    if (enabled) next.delete(type);
    else next.add(type);
    setOff(next);
    setSaving(type);
    startTransition(async () => {
      try {
        const result = await setNotificationPreferenceAction(type, enabled);
        if (!result.ok) {
          setOff(previous);
          toast.error(result.error);
        }
      } catch {
        setOff(previous);
        toast.error('Something went wrong. Please check your connection and try again.');
      } finally {
        setSaving(null);
      }
    });
  };

  const groups = Object.keys(GROUP_DESCRIPTIONS) as NotificationGroup[];
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <Card key={group}>
          <CardHeader>
            <CardTitle>{group}</CardTitle>
            <CardDescription>{GROUP_DESCRIPTIONS[group]}</CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            {NOTIFICATION_TYPE_KEYS.filter((type) => NOTIFICATION_TYPES[type].group === group).map((type) => {
              const meta = NOTIFICATION_TYPES[type];
              const id = `pref-${type}`;
              return (
                <div key={type} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <NotificationIcon type={type} className="size-8 rounded-lg" />
                  <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block text-sm font-medium">{meta.label}</span>
                    <span className="block text-xs text-muted-foreground">{meta.description}</span>
                  </label>
                  <Switch
                    id={id}
                    checked={!off.has(type)}
                    disabled={saving === type}
                    onCheckedChange={(checked) => toggle(type, checked)}
                  />
                </div>
              );
            })}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
