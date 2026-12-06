import {
  ArrowLeftRight,
  DoorOpen,
  FolderCog,
  Gauge,
  MailPlus,
  PencilLine,
  ReceiptText,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  UserMinus,
  UserPlus,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { NotificationType } from '@/lib/notifications';
import { cn } from '@/lib/utils';

const ICONS: Record<NotificationType, { icon: LucideIcon; tone: string }> = {
  invitation: { icon: MailPlus, tone: 'bg-primary/12 text-primary' },
  join_request: { icon: DoorOpen, tone: 'bg-primary/12 text-primary' },
  member_joined: { icon: UserPlus, tone: 'bg-success/12 text-success' },
  member_left: { icon: UserMinus, tone: 'bg-muted text-muted-foreground' },
  role_changed: { icon: ShieldCheck, tone: 'bg-chart-5/15 text-chart-5' },
  workspace_updated: { icon: FolderCog, tone: 'bg-muted text-muted-foreground' },
  expense_created: { icon: ReceiptText, tone: 'bg-primary/12 text-primary' },
  expense_on_behalf: { icon: Wallet, tone: 'bg-chart-5/15 text-chart-5' },
  expense_updated: { icon: PencilLine, tone: 'bg-chart-2/15 text-chart-2' },
  expense_deleted: { icon: Trash2, tone: 'bg-destructive/10 text-destructive' },
  settlement_recorded: { icon: ArrowLeftRight, tone: 'bg-success/12 text-success' },
  budget_threshold: { icon: Gauge, tone: 'bg-warning/20 text-warning-foreground dark:text-warning' },
  budget_exceeded: { icon: TriangleAlert, tone: 'bg-destructive/10 text-destructive' },
};

export function NotificationIcon({ type, className }: { type: NotificationType; className?: string }) {
  const { icon: Icon, tone } = ICONS[type] ?? ICONS.workspace_updated;
  return (
    <span
      aria-hidden
      className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', tone, className)}
    >
      <Icon className="size-4.5" />
    </span>
  );
}
