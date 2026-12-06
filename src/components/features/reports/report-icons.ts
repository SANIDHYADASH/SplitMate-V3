import {
  CreditCard,
  FolderKanban,
  HandCoins,
  LayoutDashboard,
  ReceiptText,
  Scale,
  Shapes,
  Target,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ReportType } from '@/lib/reports/filters';

export const REPORT_ICONS: Record<ReportType, LucideIcon> = {
  overview: LayoutDashboard,
  categories: Shapes,
  people: Users,
  trend: TrendingUp,
  workspaces: FolderKanban,
  'payment-methods': CreditCard,
  balances: Scale,
  settlements: HandCoins,
  budgets: Target,
  transactions: ReceiptText,
};
